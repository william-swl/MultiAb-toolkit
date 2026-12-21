# Library 筛选与 Session 菜单收口

## Goal
统一 Editor 与 Assemble 的 Library 筛选逻辑和视觉语义，修复变体过滤、复选框布局及 Session 菜单交互。

## Scope
- apps/web/src/library-panel.tsx
- apps/web/src/batch-design.tsx
- apps/web/src/styles.css
- apps/web/src/sequence-import-language.ts
- apps/web/src/main.tsx

## Steps
- [x] 统一筛选逻辑，修复 Subclass 与 Any 变体选择。
- [x] 统一筛选标签、选中态和空态重置。
- [x] 修复 `.bd-bar` 复选框宽度规则。
- [x] 完善 Session 菜单按钮、菜单项和响应式样式。
- [x] 运行类型检查、测试、构建；浏览器验收已执行但因当前环境下载/编辑器断言失败。
- [ ] 更新路线图并删除本计划。
