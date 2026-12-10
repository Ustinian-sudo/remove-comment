# AGENTS.md

本项目是基于 NW.js 代码注释清理桌面应用。

## 项目结构

```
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
```

## 运行

- `npm run start`：启动应用。

## 规则

开始编码请先阅读以下规则文档：

- [JavaScript 规则](docs/JAVASCRIPT.md)
- [CSS 规则](docs/CSS.md)
- [HTML 规则](docs/HTML.md)
- [Git 提交规则](docs/GIT.md)
- [其它规则](docs/OTHER.md)