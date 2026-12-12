# 阶段 2：布局与 SVG 验收

- 出图入口：`layoutAbml`、`renderAbmlSvg` 和 `checkDiagramGeometry`。
- Fc 二聚体按左右骨架放置；其他结构按链角色分类，使用固定顺序和六轮配对重心排序，保留有界的节点行距。无需随机数或浏览器 DOM。
- 渲染用形状、颜色和域标签区分结构域，用线型区分骨架、相互作用和二硫键。拆分域、连接肽长度、偶联位点、糖基、KIH 与注释放独立视觉编码。
- `npm test -- packages/core/src/abml-render.test.ts` 验收 48 个原创构型，无节点／注释框重叠或画布越界，重复渲染逐字节一致，SVG 快照稳定。
- 浏览器实际检查了 IgG 的 Fc 对称骨架、两条轻链、静态画布和结构标签。纯前端预览不访问外部服务。
- 几何检测只覆盖节点与注释框；密集多链回退布局允许相互作用连线交叉。颜色采用带标签的验证过的三分类配色。

## Editor 抗体图

[基础图](../.specs/prototype/editor-antibody.svg)和[扩展构型](../.specs/prototype/editor-antibody-variants.html)定义视觉样式。用 [abml-render.test.ts](../packages/core/src/abml-render.test.ts) 的 35 个 Library 条目复核域数、价态、二硫键、上铰链转移和几何边界。示例数据见[工程核对表](antibody-engineering-qa.md#library-固定参考序列)。

- 双臂绕各自铰链上方的支点旋转 ±28°。轮廓、端点和域内文字共用局部坐标，文字随域旋转。同角度的域先变回局部坐标再检查重叠。未识别的构型沿用通用布局。
- 完整 H 为 28 × 66。CH1 随行的上铰链与 CH1 后接 Linker 的 5 aa 铰链片段画成 12 × 24 的短条，悬停查看详情。CH2 和 CH3 共用 78 的主体宽度，CH3 上下直边对齐。Knob 只改变内侧中央轮廓。Knob 依次由 5 的转角、6 的直线和半径 11 的半圆构成，最大外伸 22。碰撞和裁剪包含该外伸。Hole 不增加外接宽度。用正反两种角色运行 includes the inward KiH protrusion。
- 互相配对的 VH–L–VL 或 VL–L–VH 在可折叠的臂、Fc 尾端及单链串联中并排。回环从前域末端到后域起点。连续接头各有命中区。接头长度优先取 ASEQ，其次取 LENGTH，缺失显示问号。紫色路径长度没有残基数含义。
- [CrossMab 浏览器验收](../scripts/verify-crossmab-browser.mjs)逐条聚焦两条铰链键并检查高亮、失焦清除和上铰链位置。[Editor 浏览器验收](../scripts/verify-editor-browser.mjs)覆盖拖动与撤销、接头命中、SVG 重开和 PNG 像素。[Batch 验收](../scripts/verify-batch-browser.mjs)检查矢量 PDF 中的连接。

### 原型比例回归

在 SVG 本地坐标中检查 [matches approved domain, bridge and linker proportions](../packages/core/src/abml-render.test.ts)。全尺寸域描边 4，骨架 8，二硫键 4.5，紫色接头 6。主标签 28，VHH 24，H 21，特异性短码 25，位点与角色 19，金色键标记 15。多突变按可用宽度缩排。抗原名 18 号（域内最小 16），放不下时完整外置并用引线指向所属域，不截断。

常规 CL 末端先沿 Fab 方向延伸，再用二次曲线转向 H。交叉臂按实际端点调整转弯处。工程 CH3 键有独立证据时使用 4/3 虚线。2 aa 接头画两段二次曲线，其余普通接头画四段。法向控制点交替偏移，幅度取 8 与端点距离五分之一的较小者。scFv 用首尾三次曲线和域间直线。VL–2 aa–CH1 的 VL 沿臂外移 15，其余配对保持原行。DVD-Ig 的内外域配色始终遵循输入特异性代码。

### 融合域外偏与单域高亮

- CH3 之后的 VH、VL、VHH 按画面左右向外错开：78 宽的 CH3 对应 64 的横移，左链向左、右链向右，CH2、CH3 主体保持同宽同轴。配对 scFv 整组外移并保持 104 的 VH–VL 间距。VH–VL 配对是否声明二硫键都不改变两域位置，二硫键只在两域之间画线和标记。普通 IgG、无 Fc 构型和 N 端融合保持原布局。测试：[fans Fc C-terminal VHH and scFv fusions symmetrically outward](../packages/core/src/abml-render.test.ts)。
- 悬停域用青色描边和轻微外光，选中域保持蓝色描边，其他域、文字和连接保持原色与原透明度。独立的整链查看仍用 0.35 透明度，单域操作不会触发。验收：[verify-editor-browser.mjs](../scripts/verify-editor-browser.mjs) 在画布高亮接头时检查全部域和文字的计算透明度为 1。
