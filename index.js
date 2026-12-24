import { inspectXfl, rotateJoint } from './lib/xfl.js';

export const name = 'dsh-animate-kit';
export const inject = ['tools'];

const jsonOutput = {
  schema: {},
  render(_args, value) {
    return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
  },
};

export const inspectTool = {
  name: 'an_xfl_inspect',
  description:
    '只读检查 Animate 2020 未压缩 XFL 的 IK 骨骼：按层和关节列出父子链、引用元件、旋转约束、State 与逐帧角度，并给出可直接用于 an_xfl_rotate_joint 的 layer/node 名。路径可以是 XFL 文件夹、其 DOMDocument.xml 或同名 .xfl 标记文件。不是打开 FLA；要先把 FLA 在 Animate 2020 中另存为未压缩 XFL。',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'XFL 文件夹、DOMDocument.xml 或同名 .xfl 标记文件的绝对路径。',
      },
      includeArrays: {
        type: 'boolean',
        description: '设为 true 时额外返回每个关节的 xArray/yArray 原始数组；默认只给角度采样。',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
  output: jsonOutput,
  isConcurrencySafe: () => true,
  async execute(args, execution) {
    execution?.signal?.throwIfAborted();
    return inspectXfl(args.path, { includeArrays: args.includeArrays === true });
  },
};

export const rotateTool = {
  name: 'an_xfl_rotate_joint',
  description:
    '创建一个新 XFL 修订：把指定 IK 关节及其整棵子树绕该关节枢轴旋转，同步后代的 x/y/角度、目标 State.angle，并按需同步第 1 帧 DOMSymbolInstance 基础 matrix。源 XFL 绝不修改，output 必须是尚不存在的新文件夹。传入 rotationRad（恒定）或 rotationRadSeries（逐采样）之一。打开返回的 openPath 即可让 Animate 2020 重算显示。v0.1 只支持 named layer 中只有一个 IKTree 的情况；这是正向关节角度编辑，不是 IK 目标反解，约束越界只警告不阻止。',
  parameters: {
    type: 'object',
    properties: {
      source: {
        type: 'string',
        description: '源 XFL 的绝对路径（文件夹、DOMDocument.xml 或 .xfl 标记文件）；不会被修改。',
      },
      output: {
        type: 'string',
        description: '新 XFL 副本的文件夹绝对路径，必须不存在。建议加版本号，例如 E:\\work\\monkey-pose-v2。',
      },
      layer: {
        type: 'string',
        description: 'IK pose 层的名字（用 an_xfl_inspect 查，例如 骨架_35）。',
      },
      node: {
        type: 'string',
        description: '要旋转的关节 name（用 an_xfl_inspect 查，例如 ikNode_96）。',
      },
      rotationRad: {
        type: 'number',
        description: '恒定角度增量（弧度），加到每个 angleArray 采样。与 rotationRadSeries 二选一。',
      },
      rotationRadSeries: {
        type: 'array',
        items: { type: 'number' },
        description: '逐采样角度增量（弧度），长度必须等于该关节 angleArray 的采样数；与 rotationRad 二选一。',
      },
      includeInitialPose: {
        type: 'boolean',
        description: '默认 true：把首采样的增量同时应用到第 1 帧基础 matrix。不想改首帧时设 false，或在 series 首项放 0。',
      },
    },
    required: ['source', 'output', 'layer', 'node'],
    additionalProperties: false,
  },
  output: jsonOutput,
  isConcurrencySafe: () => false,
  async execute(args, execution) {
    execution?.signal?.throwIfAborted();
    return rotateJoint(args);
  },
};

/**
 * Host half of @local/dsh-animate-kit.
 *
 * Tools are registered as effects on the plugin context, so unloading or
 * reloading the package removes the two model-facing tools with it.
 */
export function apply(ctx) {
  ctx.effect(() => {
    const disposers = [
      ctx.tools.register(inspectTool),
      ctx.tools.register(rotateTool),
    ];
    return () => {
      for (const dispose of disposers.reverse()) {
        try {
          dispose?.();
        } catch {
          // The registry can already have torn down this registration.
        }
      }
    };
  });
}
