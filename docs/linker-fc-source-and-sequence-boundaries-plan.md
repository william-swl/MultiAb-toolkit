# Linker 显示、Fc 亚类权限与序列边界识别开发计划

## 1. Linker 改用实线曲线

画布现在将连续 `L` 域连成虚线路径，拉开的 domain pairing 也用点线。后者容易被看作链上的 Linker。见 [SVG 渲染](../packages/core/src/abml-svg.ts#L106) 和 [图例定义](../packages/core/src/abml-glyph.ts#L124)。

- 只在物理链中存在 `L` 域的位置绘制实线曲线。曲线端点沿用现有域锚点，连续多个 `L` 域沿用合并路径。有手动拖动位置时，曲线经过相应的 Linker 控制位置。单残基和末端 Linker 同样适用。
- 保留 domain pairing 点线及其绕行规则。同步更新独立 `L` 图形、图例和 SVG 无障碍说明。交互画布、预览和导出共用渲染逻辑，保留已有的点击区域、链高亮和选中反馈。
- 在 `abml-render.test.ts` 和相关 CrossMab 渲染测试中验证曲线、末端锚点、连续 `L` 域和 pairing。浏览器里检查同一张图上同时出现 Linker 与拉开的 pairing 时，默认比例和拖动后都能区分。

## 2. 用输入来源控制右侧 Fc 亚类下拉

右侧的 `Reference subclass` 目前只检查 `canEdit` 和 Fc 目标链。序列导入、Gallery、Library 和 AbML 文本最终进入共用的编辑器状态，现有快照没有显式记录来源。见 [Fc 面板](../apps/web/src/fc-mutation-panel.tsx#L146)、[编辑器加载入口](../apps/web/src/editor.tsx#L335) 和 [快照与 SVG 元数据](../apps/web/src/editor-state.ts#L10)。

- 在 `EditorSnapshot` 中显式记录来源和成功后端注释的状态。手动输入序列和 FASTA 导入成功并载入后，标记为后端注释来源。Gallery 和批量入口按实际载入的结果传递状态，即使结果没有可用的 Fc 编号。对旧快照和旧 SVG，可用已保存的后端注释作为锁定证据；来源仍无法确定时不启用下拉。
- 按“只有直接粘贴 AbML 才允许”的字面范围，识别用有效 AbML 完整替换文档的粘贴动作。局部粘贴、编辑已有文档、拖动节点和清除陈旧编号继承现有权限。内置 Library、离线 Gallery 和无法确认来源的旧项目默认只读。将状态随撤销、重做、本地恢复、批量编辑和带项目元数据的 SVG 往返保存。
- 在 `FcMutationPanel` 和 `setFcSubclass` 同时执行权限判断。锁定时仍显示当前参考亚类、`Mixed` 或 `Not specified`，并提示由导入来源决定。锁定范围为右侧参考亚类切换，Fc mutation preset 仍按原有坐标与证据判断。
- 单域注释只在 `H`、`CH2` 或 `CH3` 的后端比对结果成功绑定并应用后触发锁定。其他域的结果、请求失败、取消或过期响应均沿用原权限。在手动注释和自动刷新共用的结果写入路径上执行同一规则。
- 验收覆盖完整粘贴、局部粘贴、Library、手工序列、FASTA、在线与离线 Gallery、批量、无 Fc 编号的后端响应、重新打开 SVG、撤销重做。确认锁定后仍可执行已有证据支持的 Fc mutation preset。

## 3. 用通用规则识别 CrossMab 接缝和上铰链

当前有两处依赖整链哈希的运行时规则。`crossmab.py` 用一对完整链的哈希确定上铰链及绝对边界，`disulfides.py` 用整套链的哈希为 Faricimab 和 Glofitamab 填入二硫键。两者都要替换。公开参考序列用于回归测试。域级 ASEQ 指纹继续用于检查编号和注释是否仍对应当前域序列。 [CrossMab 参考路径](../apps/sequence_service/crossmab.py#L18) · [二硫键参考路径](../apps/sequence_service/disulfides.py#L79)

### 3.1 建立分阶段识别流程

1. **扫描和配对候选。** 保留现有域扫描，记录原始坐标、包络和模型起止位置。从高置信 `VH–CL` 与 `VL–CH1` 模块收集配对候选，短接缝先作为候选区段。配对使用模块和域坐标；同一条链有多个模块时按具体域归属，涵盖 2+1 串联结构。链名、输入顺序和分子名只用于展示。对多个合理解释保留候选，禁止按输入顺序挑一对。
2. **确定 S 边界。** 仅在高置信 `VL–CH1` 交换接缝，用 VL FR4 对齐终点、CH1 起始侧翼和参考位置判断。复用现有参考比对，扩展当前只接受单一精确 FR4 尾序列的情况，使参考支持的 VL 末端 `S` 和紧随其后的接缝 `S` 可区分。分别核对插入和替换假设。只有边界与操作唯一、且只划出恰好一个 `S` 时，生成独立 `L` 和 `ASEQ`。覆盖 `S` 在两域包络之间、被 VL 包络吸收、被 CH1 包络吸收的情况。普通 Fab、未定位边界、多个候选切点和非 `S` 间隔沿用当前通用处理。 [现有接缝观察](../apps/sequence_service/recognize.py#L400)
3. **确定上铰链边界。** 对高置信 CH1 短链，验证被扫描为 CH1 的末端与已知恒定区边界对齐，紧邻链末端的剩余序列能定位至参考上铰链。`EPKSC` 在这些条件和唯一互补臂下可识别为 `upper_hinge`。兼容参考支持的上铰链变体，保持亚类和参考位置约束。对侧评估 `CL` 后的铰链及其局部对齐。候选弱、铰链位置冲突或互补臂不唯一时保留候选，既有通用 `H` 长度阈值继续用于其他路径。 [末端铰链规则](../apps/sequence_service/recognize.py#L453) · [现有 Fab 配对](../apps/sequence_service/recognize.py#L619)
4. **统一输出。** 在生成最终 AbML、`ASEQ`、二硫键和编号前完成边界调整。`VL`、`L`、`CH1`、`upper_hinge` 的物理坐标必须连续且不重叠。沿用 `upper_hinge` 结构片段及附在 CH1 `ASEQ` 末端的现有表达，从 `CH1` 的生物学边界与扩展后的 `ASEQ` 分别取得编号和显示范围。接缝观察保留原生位置和插入或替换语义，CH1 的 EU 映射使用实际保留的参考位点。更新前端接缝编辑器，使“已观察”状态能识别现有独立 `L`，应用、清除或替换时只操作一次，并覆盖撤销重做。 [最终输出流程](../apps/sequence_service/recognize.py#L1090) · [接缝编辑](../packages/core/src/junction-sequence.ts#L23)

### 3.2 将结构注释和二硫键迁移到局部证据

1. 在通用路径上生成结构注释。现有 v1 支持 `bond: 'unknown'`，可先用它表达上铰链已定位、残基键未知的情况。前端读取还要求 CH1、CL 和 H 均能绑定到唯一区域，并检查域配对。如果能确认片段但无法绑定其中一项，则保留诊断，并核查片段显示是否需要独立字段。优先复用现有格式，保持旧项目 SVG 可读。新增 `L` 会改变 `crossMabDetails` 的固定下标条件，需改为按物理邻接和域类型定位，验证受支持的交换和往返。 [v1 结构注释校验与交换条件](../packages/core/src/crossmab.ts#L89)
2. 将二硫键按 Fab、Fc 铰链和 CH3 三类独立解析。Fab 候选由配对臂及局部 EU 和 CL 末端位置给出，涵盖常规臂和转移上铰链。Fc 铰链候选由已配对 Fc 链上相容的 EU Cys 给出。工程化 CH3 键要求互补角色和两端局部 Cys 位点均有支持。用最终链坐标和 `ASEQ` 再校验两端均为 Cys、跨链、归属唯一且每个位点最多使用一次。非共价域配对和已验证的残基键分别存储。 [现有二硫键解析](../apps/sequence_service/disulfides.py#L176)
3. 对新导入结果，使用证据支持的 `canonical` 或 `predicted`，并复用已有的 `unknown` 表达不确定情况。`annotated` 用于已有项目中实际保存的来源注释或明确导入的来源证据。纯序列输入即使与公开样本完全相同，也按照同样规则推断。回归测试逐一核对 Faricimab 和 Glofitamab 当前已知的键。能独立支持的键应保留端点并更新证据标签，缺少独立支持的键应显示为待复核，不再自动补齐已知药物的键数。 [二硫键证据类型](../packages/core/src/crossmab.ts#L122)
4. 通用路径与前端兼容性验收通过后，删除 `describe_reference_arm` 的哈希入口、专用绝对坐标和补丁逻辑，以及二硫键的 `_reference_request` 和整套链哈希表。用结构推断测试取代依赖参考特判的断言。检查新增代码中没有用名称、输入顺序、链长度或固定链坐标间接恢复同样的特判。更新架构和 CrossMab 文档。 [参考处理调用点](../apps/sequence_service/recognize.py#L1094) · [现有浏览器回归](../scripts/verify-crossmab-browser.mjs)

## 4. 将 scFv 游离 C 端的 Vκ–Cκ 边界 R 标为 Linker

现有 κ 接缝调整要求同一物理链同时出现 VL 和 CL 命中。末端游离单残基则会落到通用分类的 `X`。见 [κ 接缝调整](../apps/sequence_service/recognize.py#L380) 和 [末端区段分类](../apps/sequence_service/recognize.py#L490)。

- 用 Ivonescimab 的完整链通过同一个序列服务复现。以受支持的链内 scFv 拓扑、末端 κ VL 命中与可定位的 FR4 末端为证据。满足这些条件且 VL 后到物理链末端恰好剩一个 `R` 时，生成单残基 `L`，保留原始 `R` 和链坐标。常规 `VL–CL` 接缝继续由已有规则处理。
- 添加 Ivonescimab 正例，以及孤立 VL、非 κ VL、`R` 之后仍有序列、缺少 scFv 配对证据和常规 `VL–CL` 负例。核对 scFv 配对、VL 编号、画布曲线和逐链导出。

## 实施顺序和交付检查

| 阶段 | 改动与验证 | 完成条件 |
| --- | --- | --- |
| 1. 固定基线 | 在 `test_recognize.py` 和 `test_crossmab.py` 添加边界用例，在 `test_api.py` 或现有真实 HMM 验证脚本记录下表的输入和断言。抓取旧结果的区域、配对、键和 ASEQ 作为比较基线。 | 测试能分别定位接缝、片段边界、二硫键或序列拼接的差异。 |
| 2. 实现 CrossMab 通用路径 | 修改 `recognize.py`、`crossmab.py` 和 `disulfides.py`，按配对候选、边界调整、最终坐标校验的顺序执行。同步修改 `packages/core/src/crossmab.ts` 和接缝编辑读写。 | Faricimab、远端变体和 Cibisatamab 经同一路径得到预期结构，Glofitamab 和常规 Fab 通过回归。局部规则可独立解释每条输出的残基键。 |
| 3. 删除整链特判 | 删除结构和二硫键的哈希表与运行时分支，更新后端架构文档、API 和浏览器回归断言。 | 重新排序或重命名链、替换远离边界的残基，仍得到相同的局部分区和证据级别。实际修改局部证据时，只有相应判断退回候选。 |
| 4. 完成 scFv 末端和视觉表达 | 添加 Ivonescimab 边界用例，改 Linker 曲线、图例、独立 `L` 图形及导出。用真实单残基末端和 CrossMab 接缝检查点击、拖动和链高亮。 | 单残基 `L`、连续 `L` 和 pairing 可同时辨认。交互、预览、静态导出和逐链下载一致。 |
| 5. 完成 Fc 来源权限 | 在编辑器、单域结果写入、Gallery 和批量状态流转中贯通来源字段，测试完整粘贴和局部修改、重新载入、撤销重做及失败响应。 | 在符合条件的 AbML 上，VH/VL 或 CH1 结果不锁；`H`、`CH2` 或 `CH3` 的比对结果成功应用即锁。全链注释载入直接锁，Fc preset 仍按原规则可用。 |
| 6. 全量验收 | 运行 `sh scripts/test-sequence-service.sh`、`npm test`、`npm run typecheck`，以及 `crossmab-reference`、`engineering-review`、`variable-numbering`、`rem-reference`、`fc-workflow`。用真实服务跑手工表单、FASTA、Gallery 和旧版项目 SVG。 | 同一组物理链的三种导入方式产生相同结构。新旧 SVG 均能重开，完整链序列逐残基一致。所有用例通过后再交付。 |

阶段 4 的画布工作和阶段 5 可与后端迁移并行。后端边界、二硫键与兼容性作为同一交付单元，先完成通用路径验证，再移除特判。同一份测试结果应同时核对两个坐标层级：区域覆盖按输入链坐标，编号和键端点按最终 ASEQ 对回输入链。

## CrossMab 验收样本与当前基线

已将仓库中的完整链样本通过本机 `POST /v1/annotate` 实测。当前四组样本的区域覆盖连续且无重叠。现有 CrossMab 与边界识别单测共 38 项通过。下表用于后续验收，坐标从 1 起算。

| 样本 | 当前后端结果 | 实施后的验收 |
| --- | --- | --- |
| [Faricimab 公开参考](../apps/sequence_service/acceptance/patent-holdout-truth.csv#L6) | Ang-2 短链的 `S110` 纳入 VL，209–213 正确识别为 `upper_hinge` | `S110` 输出为 `L`，209–213 按通用规则显示为 `upper_hinge`。逐条核对二硫键端点及其证据。整链序列逐残基一致 |
| [Faricimab 参考失配用例](../apps/sequence_service/test_crossmab.py#L17) | 沿用现有测试的短链远端单点差异。`S110` 与 209–213 均为 `X`，后者带 `H` 候选 | `S110` 输出为 `L`，209–213 显示为 `upper_hinge`，键证据按实际结果标注 |
| [Cibisatamab](../apps/sequence_service/acceptance/independent-full-chain-v3.csv#L16) | 独立 2+1 CrossMab 公开样本。短链 `S111` 与 210–214 均为 `X`，后者带 `H` 候选 | 两处分别识别为 `L` 和 `upper_hinge`，保留交叉臂与其余链的拓扑 |
| [Glofitamab](../apps/sequence_service/acceptance/independent-full-chain-v2.csv#L42) | 2+1 对照。串联重链的双残基 Linker 和 `CH1–H–CH2` 已正确识别 | 保留现有 `L` 和 `H` 的边界及交叉臂拓扑 |

再用可控单测区分 S 插入与替换，并覆盖常规 Fab、有竞争配对的 CrossMab、短链末端无可靠铰链证据、缺失一个键端 Cys，以及域编号和链坐标因接缝长度改变的情况。对同一局部序列分别改变远端残基、链名或链顺序，比较分类和证据。用旧项目 SVG 验证原有结构注释仍可读取，用新导入项目验证推断证据能正确往返保存。现有真实服务基线通过 FASTA 请求取得，手工表单和 FASTA 的一致性由实现后的端到端测试验证。
