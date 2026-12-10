# AGENTS.md

本项目是基于 NW.js 代码注释清理桌面应用。

## 项目结构

app/remove-comment/
├── src/
│   ├── static/			# 静态资源目录
│   │   ├── css/        # 静态资源目录
│   │   ├── js/         # css目录
│   │   ├── lib/        # js目录
│   │   ├── img/        # 图片目录
│   │   └── font/       # 字体目录
│   ├── utils/          # 工具方法目录
│   ├── views/          # 视图目录
│   ├── main.js         # NW.js 主进程
│   └── main.html       # 主界面
└── package.json

data/                   # 应用数据目录
└── remove-comment/     # 应用目录（和项目目录名称保持一致）
    ├── logs/           # 日志目录
    └── setting.json    # 配置文件

docs/                   # 项目约定文档
├── JAVASCRIPT.md
├── CSS.md
├── HTML.md
└── PROJECT_STRUCTURE.md

## 运行

- `npm start`：启动应用。

## 通用约定

- 项目源码文件使用 snake_case 命名。

## 约定文档

- [JavaScript 约定](docs/JAVASCRIPT.md)
- [CSS 约定](docs/CSS.md)
- [HTML 约定](docs/HTML.md)

## Never 规则

- Never 修改 `src/static/lib/` 下的第三方库
- Never 在 css 中使用硬编码颜色值——使用主题变量
