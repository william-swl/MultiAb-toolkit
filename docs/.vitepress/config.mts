import { defineConfig } from 'vitepress'

export default defineConfig({
  base: '/MultiAb-toolkit/',
  title: 'MultiAb Toolkit',
  description: 'Multispecific Antibody Design, Sequence Annotation & AbML 1.3 Documentation',
  appearance: false,
  cleanUrls: true,
  ignoreDeadLinks: [
    /^https?:\/\/127\.0\.0\.1/,
    /^https?:\/\/localhost/,
  ],

  rewrites: {
    'en/:rest*': ':rest*',
  },

  themeConfig: {
    search: {
      provider: 'local',
      options: {
        locales: {
          zh: {
            translations: {
              button: {
                buttonText: '搜索文档',
                buttonAriaLabel: '搜索文档',
              },
              modal: {
                noResultsText: '无法找到相关结果',
                resetButtonTitle: '清除查询条件',
                footer: {
                  selectText: '选择',
                  navigateText: '切换',
                  closeText: '关闭',
                },
              },
            },
          },
        },
      },
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/william-swl/MultiAb-toolkit' },
    ],
  },

  locales: {
    root: {
      label: 'English',
      lang: 'en-US',
      title: 'MultiAb Toolkit',
      description: 'Multispecific Antibody Design, Sequence Annotation & AbML 1.3 Documentation',
      themeConfig: {
        nav: [
          { text: 'Quickstart', link: '/quickstart' },
          { text: 'Guide', link: '/guide/editor' },
          { text: 'AbML 1.3', link: '/abml/grammar' },
          { text: 'Science', link: '/science/references-and-numbering' },
          { text: 'Dev & API', link: '/dev/setup-and-architecture' },
        ],
        sidebar: [
          {
            text: 'Start Here',
            items: [
              { text: '5-Minute Quickstart', link: '/quickstart' },
            ],
          },
          {
            text: 'User Guide',
            items: [
              { text: 'Workflow & FAQ', link: '/guide/workflow-and-faq' },
              { text: 'Editor & Workbench', link: '/guide/editor' },
              { text: 'Sequences & Engineering', link: '/guide/sequences-and-engineering' },
              { text: 'Batch Workbench, CLI & Session JSON', link: '/guide/batch-and-cli' },
            ],
          },
          {
            text: 'AbML 1.3 Specification',
            items: [
              { text: 'Grammar & Data Spec', link: '/abml/grammar' },
            ],
          },
          {
            text: 'Antibody Science & Rules',
            items: [
              { text: 'References & Numbering Schemes', link: '/science/references-and-numbering' },
              { text: 'Engineering Rules & Review Logic', link: '/science/engineering-rules' },
              { text: 'Benchmarks & Known Limitations', link: '/science/benchmarks' },
            ],
          },
          {
            text: 'Development & API',
            items: [
              { text: 'Setup, Architecture & Maintenance', link: '/dev/setup-and-architecture' },
              { text: 'Sequence Service HTTP API', link: '/dev/sequence-api' },
            ],
          },
        ],
        outline: { label: 'On this page', level: [2, 3] },
        docFooter: { prev: 'Previous', next: 'Next' },
      },
    },

    zh: {
      label: '简体中文',
      lang: 'zh-CN',
      link: '/zh/',
      title: 'MultiAb Toolkit',
      description: '多特异性抗体设计、序列注释与 AbML 1.3 规范文档中心',
      themeConfig: {
        nav: [
          { text: '快速上手', link: '/zh/quickstart' },
          { text: '使用指南', link: '/zh/guide/editor' },
          { text: 'AbML 1.3', link: '/zh/abml/grammar' },
          { text: '科学规则', link: '/zh/science/references-and-numbering' },
          { text: '开发与 API', link: '/zh/dev/setup-and-architecture' },
        ],
        sidebar: [
          {
            text: '快速上手',
            items: [
              { text: '5 分钟快速上手', link: '/zh/quickstart' },
            ],
          },
          {
            text: '使用指南',
            items: [
              { text: '典型工作流与常见问题', link: '/zh/guide/workflow-and-faq' },
              { text: '编辑器与工作台', link: '/zh/guide/editor' },
              { text: '序列导入与工程编辑', link: '/zh/guide/sequences-and-engineering' },
              { text: '批量工作台、CLI 与会话 JSON', link: '/zh/guide/batch-and-cli' },
            ],
          },
          {
            text: 'AbML 1.3 规范',
            items: [
              { text: '语法与数据规范', link: '/zh/abml/grammar' },
            ],
          },
          {
            text: '抗体科学与工程规则',
            items: [
              { text: '参考序列与编号体系', link: '/zh/science/references-and-numbering' },
              { text: '抗体工程规则与审查详解', link: '/zh/science/engineering-rules' },
              { text: '识别基准与已知局限', link: '/zh/science/benchmarks' },
            ],
          },
          {
            text: '开发与接口',
            items: [
              { text: '本地开发、架构与维护', link: '/zh/dev/setup-and-architecture' },
              { text: '序列服务 HTTP API', link: '/zh/dev/sequence-api' },
            ],
          },
        ],
        outline: { label: '本页目录', level: [2, 3] },
        docFooter: { prev: '上一页', next: '下一页' },
        returnToTopLabel: '回到顶部',
        sidebarMenuLabel: '菜单',
        langMenuLabel: '切换语言',
      },
    },
  },
})
