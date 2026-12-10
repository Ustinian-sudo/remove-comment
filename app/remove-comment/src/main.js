'use strict';

const path = require('path');

const srcDir = path.basename(__dirname) === 'src' ? __dirname : path.join(__dirname, 'src');

nw.Window.open('src/main.html?src=' + encodeURIComponent(srcDir), {
	width: 1120,
	height: 780,
	min_width: 900,
	min_height: 620,
	title: '注释清理工具'
}, function (win) {
	win.on('loaded', function () {
		win.show();
		win.focus();
	});
});
