import { inspectXfl, rotateJoint, animateBones } from './lib/xfl.js';
import { buildContactSheet, buildCompareSheet } from './lib/raster.js';
import { registerEmbeddedSkills } from './lib/skill.js';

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

export const boneAnimationTool = {
  name: 'an_xfl_animate_bones',
  description:
    '给已有的 XFL IK 骨架一次写入多关节逐采样旋转序列，输出一个新的骨骼动画 XFL 修订。适合：在 Animate 用 Bone 工具搭好 rig 后，让肩、肘、腕等关节在多条轨道上一起运动。每条 track 给 node + rotationDegSeries（度）或 rotationRadSeries（弧度），序列长度须等于该关节 angleArray 的采样数；可用 includeInitialPose 控制首帧基础矩阵。源 XFL 不改，output 必须是新文件夹，所有关节只产生一个最终修订。它是多关节正向姿势驱动（FK式）——不是自动建骨、不是 IK 目标反解；完成后仍要在 Animate 2020 打开重算并抽帧验收。',
  parameters: {
    type: 'object',
    properties: {
      source: {
        type: 'string',
        description: '源 XFL 的绝对路径（文件夹、DOMDocument.xml 或 .xfl 标记文件）；不会被修改。',
      },
      output: {
        type: 'string',
        description: '新 XFL 修订的文件夹绝对路径，必须不存在。',
      },
      layer: {
        type: 'string',
        description: 'IK pose 层的名字（用 an_xfl_inspect 查）。该层必须恰好有一个 IKTree。',
      },
      tracks: {
        type: 'array',
        minItems: 1,
        maxItems: 64,
        items: {
          type: 'object',
          properties: {
            node: { type: 'string', description: '关节 name（用 an_xfl_inspect 查，不是 boneName）。' },
            rotationDegSeries: {
              type: 'array',
              items: { type: 'number' },
              description: '逐采样角度增量（度）；与 rotationRadSeries 二选一。长度须等于 angleArray 的采样数。',
            },
            rotationRadSeries: {
              type: 'array',
              items: { type: 'number' },
              description: '逐采样角度增量（弧度）；与 rotationDegSeries 二选一。',
            },
            includeInitialPose: {
              type: 'boolean',
              description: '可选：是否把首采样增量同步到第 1 帧基础 matrix。默认跟随顶层 includeInitialPose 或 true。',
            },
          },
          required: ['node'],
          additionalProperties: false,
        },
        description: '多关节轨道。每个关节一条；同一关节不能重复，否则报错。',
      },
      includeInitialPose: {
        type: 'boolean',
        description: '所有 tracks 的默认：是否把首采样增量同步到第 1 帧基础 matrix；默认 true。',
      },
    },
    required: ['source', 'output', 'layer', 'tracks'],
    additionalProperties: false,
  },
  output: jsonOutput,
  isConcurrencySafe: () => false,
  async execute(args, execution) {
    execution?.signal?.throwIfAborted();
    return animateBones(args);
  },
};

export const contactSheetTool = {
  name: 'an_contact_sheet',
  description:
    '把一组 Animate 抽帧 PNG 拼成带帧标签的 contact sheet（PNG），用于快速视觉质检或镜头总览。输入通常是 mcp__animate__capture_frame 返回的 path 列表。仅读取 PNG，不控制 Animate；透明像素会合成到白底；输出文件已存在时必须显式 overwrite:true。',
  parameters: {
    type: 'object',
    properties: {
      paths: {
        type: 'array',
        items: { type: 'string' },
        minItems: 1,
        maxItems: 64,
        description: '要拼接的 PNG 绝对路径，按给定顺序排列；最多 64 张。',
      },
      output: {
        type: 'string',
        description: '输出 PNG 的绝对路径，父目录会自动创建；必须是 .png。',
      },
      columns: {
        type: 'integer',
        minimum: 1,
        maximum: 12,
        description: '每行几张；省略时最多 4 张。',
      },
      tileWidth: {
        type: 'integer',
        minimum: 96,
        maximum: 1024,
        description: '每张缩略图的宽度（像素）；默认 320。',
      },
      labels: {
        type: 'array',
        items: { type: 'string' },
        description: '可选，与 paths 等长的标签；默认用文件名开头的帧号或 F+序号。文字以 ASCII 显示。',
      },
      overwrite: {
        type: 'boolean',
        description: '默认 false：output 已存在时拒绝写入；传 true 才覆盖。',
      },
    },
    required: ['paths', 'output'],
    additionalProperties: false,
  },
  output: jsonOutput,
  isConcurrencySafe: () => true,
  async execute(args, execution) {
    execution?.signal?.throwIfAborted();
    return buildContactSheet(args);
  },
};

export const compareFramesTool = {
  name: 'an_compare_frames',
  description:
    '批量逐像素对比参考帧与当前帧：返回 MAE、RMSE、变化像素数/占比/包围盒，并生成一行一对的 REFERENCE / CURRENT / DIFFERENCE 对比 PNG 及同名 .metrics.json。用于对比 Animate 抽帧与参考图或上一修订。先合成到白底再比较；尺寸不一致的对会标记 error。输出已存在时必须显式 overwrite:true。',
  parameters: {
    type: 'object',
    properties: {
      pairs: {
        type: 'array',
        minItems: 1,
        maxItems: 48,
        items: {
          type: 'object',
          properties: {
            reference: { type: 'string', description: '参考 PNG 的绝对路径。' },
            current: { type: 'string', description: '当前帧 PNG 的绝对路径。' },
            label: { type: 'string', description: '可选标签；默认从 reference 文件名推导帧号。' },
          },
          required: ['reference', 'current'],
          additionalProperties: false,
        },
        description: '要对比的帧对，按给定顺序每个一行。',
      },
      output: {
        type: 'string',
        description: '对比总览 PNG 的绝对路径；metrics 报告写到同路径去掉 .png 后的 .metrics.json。',
      },
      tolerance: {
        type: 'integer',
        minimum: 0,
        maximum: 255,
        description: '像素任一 RGB 通道差超过该值才算 changed；默认 8。',
      },
      tileWidth: {
        type: 'integer',
        minimum: 96,
        maximum: 1024,
        description: '每张对比缩略图的宽度（像素）；默认 240。',
      },
      overwrite: {
        type: 'boolean',
        description: '默认 false：output 或 metrics.json 已存在时拒绝写入；传 true 才覆盖。',
      },
    },
    required: ['pairs', 'output'],
    additionalProperties: false,
  },
  output: jsonOutput,
  isConcurrencySafe: () => true,
  async execute(args, execution) {
    execution?.signal?.throwIfAborted();
    return buildCompareSheet(args);
  },
};

/**
 * Host half of dsh-animate-kit.
 *
 * Tools and bundled skills are registered as effects on the plugin context,
 * so unloading or reloading the package removes them with it.
 */
export function apply(ctx) {
  ctx.effect(() => {
    const disposers = [
      ctx.tools.register(inspectTool),
      ctx.tools.register(rotateTool),
      ctx.tools.register(boneAnimationTool),
      ctx.tools.register(contactSheetTool),
      ctx.tools.register(compareFramesTool),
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
  registerEmbeddedSkills(ctx);
}
