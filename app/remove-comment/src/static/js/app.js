'use strict';

const fs = require('fs');
const path = require('path');

const querySrc = new URLSearchParams(window.location.search).get('src');
const bootstrapSrc = querySrc || path.resolve(process.cwd(), 'src');
const fileWalker = require(path.join(bootstrapSrc, 'utils', 'file_walker.js'));
const SRC_DIR = fileWalker.resolveSrcDir();
const commentRemover = require(path.join(SRC_DIR, 'utils', 'comment_remover.js'));

const SUPPORTED_EXTENSIONS = commentRemover.SUPPORTED_EXTENSIONS;
const IGNORED_DIRS = ['node_modules', '.git', '.svn', '.hg', '.idea', '.vscode', 'dist', 'build', 'out'];
const PAINT_INTERVAL = 30;

const EXT_LABELS = {
	'.js': 'JS',
	'.css': 'CSS',
	'.html': 'HTML',
	'.htm': 'HTML',
	'.php': 'PHP',
	'.ini': 'INI',
	'.sql': 'SQL'
};

const EXT_CLASSES = {
	'.js': 'js',
	'.css': 'css',
	'.html': 'html',
	'.htm': 'html',
	'.php': 'php',
	'.ini': 'ini',
	'.sql': 'sql'
};

const els = {
	fileCount: $('#file-count'),
	btnAddFiles: $('#btn-add-files'),
	btnAddFolder: $('#btn-add-folder'),
	btnClear: $('#btn-clear'),
	dropzone: $('#dropzone'),
	fileList: $('#file-list'),
	footStatus: $('#foot-status'),
	footHint: $('#foot-hint'),
	progressTrack: $('#progress-track'),
	progressBar: $('#progress-bar'),
	outputTarget: $('#output-target'),
	optMergeBlank: $('#opt-merge-blank'),
	btnStart: $('#btn-start'),
	inputFiles: $('#input-files'),
	inputFolder: $('#input-folder')
};

const state = {
	running: false,
	cancelled: false,
	files: [],
	copyRoots: [],
	lastSummary: '',
	footTimer: null,
	stats: {
		total: 0,
		done: 0,
		comments: 0,
		skipped: 0,
		failed: 0
	}
};

function makeRecord(absPath, baseDir, relPath) {
	let relative = relPath;
	if (!relative) {
		relative = baseDir ? path.relative(baseDir, absPath) : path.basename(absPath);
	}
	return {
		absPath: absPath,
		baseDir: baseDir || '',
		relPath: relative,
		status: 'pending',
		removed: 0,
		message: ''
	};
}

function targetDirFor(rootDir) {
	const normalized = path.normalize(rootDir);
	const trimmed = normalized.replace(/[\\/]+$/, '');
	if (!trimmed) {
		return normalized + '-decomment';
	}
	if (/^[A-Za-z]:$/.test(trimmed)) {
		return trimmed + path.sep + '-decomment';
	}
	return path.join(path.dirname(trimmed), path.basename(trimmed) + '-decomment');
}

function addCopyRoot(rootDir) {
	if (rootDir && state.copyRoots.indexOf(rootDir) === -1) {
		state.copyRoots.push(rootDir);
	}
}

function collectRootDirs() {
	const roots = [];
	const add = function (rootDir) {
		if (rootDir && roots.indexOf(rootDir) === -1) {
			roots.push(rootDir);
		}
	};

	state.copyRoots.forEach(add);
	state.files.forEach(function (file) {
		add(file.baseDir);
	});

	return roots;
}

function updateOutputTarget() {
	const roots = collectRootDirs();

	if (!roots.length) {
		els.outputTarget.text('选择文件后自动生成').removeAttr('title');
		return;
	}

	if (roots.length === 1) {
		const target = targetDirFor(roots[0]);
		els.outputTarget.text(target).attr('title', target);
		return;
	}

	els.outputTarget.text('共 ' + roots.length + ' 个源目录，将分别生成 -decomment 副本').removeAttr('title');
}

function getRootDir(fileList) {
	const first = fileList[0];
	if (!first || !first.path) {
		return '';
	}
	const relParts = String(first.webkitRelativePath || first.name).split('/').filter(Boolean);
	const segments = first.path.split(/[\\/]/);
	const removeCount = Math.max(relParts.length - 1, 1);
	if (segments.length <= removeCount) {
		return path.dirname(first.path);
	}
	return path.normalize(segments.slice(0, segments.length - removeCount).join(path.sep));
}

function addRecords(records) {
	const seen = {};
	state.files.forEach(function (file) {
		seen[file.absPath] = true;
	});

	let added = 0;
	records.forEach(function (record) {
		if (!record || seen[record.absPath]) {
			return;
		}
		seen[record.absPath] = true;
		state.files.push(record);
		added++;
	});

	if (added) {
		state.lastSummary = '';
		renderFileList();
		updateFootStatus();
	}
}

function loadFolder(rootDir) {
	const files = fileWalker.walkFiles(rootDir, {
		ignoreDirs: true,
		supportedExtensions: SUPPORTED_EXTENSIONS
	});

	const records = files.map(function (file) {
		return makeRecord(file.absPath, rootDir, file.relPath);
	});

	addRecords(records);
	updateOutputTarget();

	if (!records.length) {
		flashFoot('该目录中没有可处理的文件');
	}
}

function loadFiles(fileList) {
	const records = [];

	fileList.forEach(function (file) {
		if (!file.path) {
			return;
		}

		const baseDir = path.dirname(file.path);

		if (!commentRemover.isSupported(file.path)) {
			addCopyRoot(baseDir);
			return;
		}
		records.push(makeRecord(file.path, baseDir));
	});

	addRecords(records);
	updateOutputTarget();

	if (!records.length) {
		flashFoot('没有可处理的受支持文件');
	}
}

function renderFileList() {
	els.fileCount.text(state.files.length);
	updateOutputTarget();
	els.fileList.empty();

	if (!state.files.length) {
		const empty = $('<div>').addClass('file-empty');
		$('<p>').addClass('empty-title').text('暂无文件').appendTo(empty);
		$('<p>').addClass('empty-desc').text('拖拽文件到上方区域，或点击“添加文件”').appendTo(empty);
		empty.appendTo(els.fileList);
		updateControls();
		return;
	}

	state.files.forEach(function (file, index) {
		const ext = path.extname(file.absPath).toLowerCase();
		const row = $('<div>')
			.addClass('file-row')
			.attr('data-index', index)
			.attr('title', file.absPath);

		$('<span>')
			.addClass('file-type ext-' + (EXT_CLASSES[ext] || 'file'))
			.text(EXT_LABELS[ext] || ext.replace('.', '').toUpperCase())
			.appendTo(row);

		const main = $('<div>').addClass('file-main');
		$('<span>').addClass('file-name').text(path.basename(file.absPath)).appendTo(main);
		$('<span>').addClass('file-path').text(file.relPath).appendTo(main);
		main.appendTo(row);

		$('<span>').addClass('file-state').text('待处理').appendTo(row);
		$('<button>').attr('type', 'button').addClass('row-remove').attr('title', '移除').text('×').appendTo(row);

		els.fileList.append(row);
		updateRow(index);
	});

	updateControls();
}

function updateRow(index) {
	const file = state.files[index];
	const row = els.fileList.find('.file-row[data-index="' + index + '"]');
	if (!file || !row.length) {
		return;
	}

	row
		.removeClass('pending processing success skipped error')
		.addClass(file.status);

	const stateEl = row.find('.file-state');
	stateEl.text(statusText(file));
	stateEl.attr('title', file.message || statusText(file));
}

function statusText(file) {
	switch (file.status) {
		case 'processing':
			return '处理中';
		case 'success':
			return '−' + file.removed + ' 处';
		case 'skipped':
			return '无注释';
		case 'error':
			return '失败';
		default:
			return '待处理';
	}
}

function updateControls() {
	const running = state.running;
	const hasFiles = state.files.length > 0;

	els.btnAddFiles.prop('disabled', running);
	els.btnAddFolder.prop('disabled', running);
	els.btnClear.prop('disabled', running || !hasFiles);
	els.progressTrack.prop('hidden', !running);

	els.btnStart
		.prop('disabled', running ? false : !hasFiles)
		.text(running ? '中断处理' : '开始处理')
		.toggleClass('is-cancel', running);

	els.optMergeBlank.prop('disabled', running);
	els.optMergeBlank.closest('.check-line').toggleClass('is-disabled', running);

	els.fileList.find('.row-remove').prop('disabled', running);
}

function updateFootStatus() {
	let status;

	if (state.running) {
		const stats = state.stats;
		status = '已处理 ' + stats.done + ' / ' + stats.total + ' · 移除 ' + stats.comments + ' 处注释';
		if (stats.failed) {
			status += ' · 失败 ' + stats.failed;
		}
	} else if (state.lastSummary) {
		status = state.lastSummary;
	} else if (!state.files.length) {
		status = '尚未添加文件';
	} else {
		status = '共 ' + state.files.length + ' 个文件';
	}

	els.footStatus.text(status);
	els.footHint.text(state.running
		? '点击“中断处理”可停止'
		: '支持拖拽文件或文件夹');
}

function flashFoot(message) {
	if (state.footTimer) {
		clearTimeout(state.footTimer);
	}
	els.footStatus.text(message);
	state.footTimer = setTimeout(function () {
		state.footTimer = null;
		updateFootStatus();
	}, 2600);
}

function updateProgress() {
	const stats = state.stats;
	const percent = stats.total ? (stats.done / stats.total) * 100 : 0;
	els.progressBar.css('width', percent + '%');
}

function mergeBlankLines(code) {
	return code.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

async function prepareCopies() {
	const roots = collectRootDirs();
	const targets = {};

	for (const rootDir of roots) {
		const target = targetDirFor(rootDir);

		if (fs.existsSync(target)) {
			const overwrite = window.confirm('输出目录已存在：\n' + target + '\n\n是否删除并重新生成？');
			if (!overwrite) {
				return null;
			}
			await fileWalker.removePath(target);
		}

		els.footStatus.text('正在复制到 ' + target);
		await fileWalker.copyDirectory(rootDir, target);
		targets[rootDir] = target;
	}

	return targets;
}

function requestCancel() {
	if (!state.running || state.cancelled) {
		return;
	}
	state.cancelled = true;
	els.btnStart.prop('disabled', true).text('正在中断…');
	els.footHint.text('正在中断，请稍候…');
}

function finishProcess(cancelled) {
	state.files.forEach(function (file, index) {
		if (file.status === 'processing') {
			file.status = 'pending';
			updateRow(index);
		}
	});

	state.running = false;
	state.cancelled = false;

	updateControls();
	updateProgress();
	els.progressTrack.prop('hidden', true);

	if (cancelled) {
		state.lastSummary = '已中断：完成 ' + state.stats.done + ' / ' + state.stats.total + ' 个文件';
	} else {
		state.lastSummary = '完成：移除 ' + state.stats.comments + ' 处注释' +
			(state.stats.failed ? ' · 失败 ' + state.stats.failed : '') +
			'，结果位于同级 -decomment 目录';
	}

	updateFootStatus();
}

async function startProcess() {
	if (state.running || !state.files.length) {
		return;
	}

	const files = state.files.slice();
	const total = files.length;
	const mergeBlank = els.optMergeBlank.prop('checked');

	state.running = true;
	state.cancelled = false;
	state.lastSummary = '';
	state.stats = {
		total: total,
		done: 0,
		comments: 0,
		skipped: 0,
		failed: 0
	};

	files.forEach(function (file) {
		file.status = 'pending';
		file.removed = 0;
		file.message = '';
	});

	renderFileList();
	updateProgress();
	updateFootStatus();
	updateControls();

	let targets;

	try {
		targets = await prepareCopies();
	} catch (err) {
		state.running = false;
		state.cancelled = false;
		updateControls();
		state.lastSummary = '复制失败：' + err.message;
		updateFootStatus();
		return;
	}

	if (!targets) {
		state.running = false;
		state.cancelled = false;
		updateControls();
		state.lastSummary = '已取消处理：输出目录保持不变';
		updateFootStatus();
		return;
	}

	if (state.cancelled) {
		finishProcess(true);
		return;
	}

	let lastPaint = Date.now();

	for (let index = 0; index < total; index++) {
		if (state.cancelled) {
			break;
		}

		const file = files[index];
		file.status = 'processing';
		updateRow(index);
		updateFootStatus();

		if (Date.now() - lastPaint > PAINT_INTERVAL) {
			await new Promise(function (resolve) {
				setTimeout(resolve, 0);
			});
			lastPaint = Date.now();
			if (state.cancelled) {
				break;
			}
		}

		try {
			const targetRoot = targets[file.baseDir];
			if (!targetRoot) {
				throw new Error('未找到对应的输出目录');
			}

			const targetPath = path.join(targetRoot, file.relPath);
			const raw = fs.readFileSync(targetPath, 'utf8');
			if (state.cancelled) {
				break;
			}

			const hasBom = raw.charCodeAt(0) === 0xFEFF;
			const source = hasBom ? raw.slice(1) : raw;
			const result = commentRemover.removeComments(source, path.extname(file.absPath));
			let code = mergeBlank ? mergeBlankLines(result.code) : result.code;

			if (state.cancelled) {
				break;
			}

			if (result.removed > 0 && code !== source) {
				fs.writeFileSync(targetPath, (hasBom ? '\uFEFF' : '') + code, 'utf8');
				file.status = 'success';
				file.removed = result.removed;
				state.stats.comments += result.removed;
			} else {
				file.status = 'skipped';
				state.stats.skipped++;
			}

			state.stats.done++;
		} catch (err) {
			state.stats.done++;
			state.stats.failed++;
			file.status = 'error';
			file.message = err.message;
		}

		updateRow(index);
		updateProgress();
		updateFootStatus();
	}

	finishProcess(state.cancelled);
}

function clearAll() {
	if (state.running) {
		return;
	}
	state.files = [];
	state.copyRoots = [];
	state.lastSummary = '';
	state.stats = { total: 0, done: 0, comments: 0, skipped: 0, failed: 0 };
	updateProgress();
	renderFileList();
	updateFootStatus();
}

/* 拖拽处理 */
function readAllEntries(reader) {
	return new Promise(function (resolve) {
		const all = [];
		const readBatch = function () {
			reader.readEntries(function (entries) {
				if (!entries.length) {
					resolve(all);
					return;
				}
				Array.prototype.push.apply(all, entries);
				readBatch();
			}, function () {
				resolve(all);
			});
		};
		readBatch();
	});
}

async function walkEntry(entry, depth) {
	if (!entry) {
		return [];
	}

	if (entry.isFile) {
		const file = await new Promise(function (resolve) {
			entry.file(function (item) {
				resolve(item);
			}, function () {
				resolve(null);
			});
		});
		return file ? [{ file: file, depth: depth }] : [];
	}

	if (entry.isDirectory) {
		if (IGNORED_DIRS.indexOf(entry.name.toLowerCase()) !== -1) {
			return [];
		}
		const children = await readAllEntries(entry.createReader());
		let results = [];
		for (const child of children) {
			const items = await walkEntry(child, depth + 1);
			results = results.concat(items);
		}
		return results;
	}

	return [];
}

function baseDirFor(file, depth) {
	let base = path.dirname(file.path);
	const climb = Math.max(depth - 1, 0);
	for (let i = 0; i < climb; i++) {
		base = path.dirname(base);
	}
	return base;
}

async function handleDrop(dataTransfer) {
	const items = dataTransfer && dataTransfer.items ? Array.prototype.slice.call(dataTransfer.items) : [];
	const entries = [];

	if (items.length) {
		items.forEach(function (item) {
			if (item.kind === 'file' && item.webkitGetAsEntry) {
				const entry = item.webkitGetAsEntry();
				if (entry) {
					entries.push(entry);
				}
			}
		});
	}

	let collected = [];

	if (entries.length) {
		for (const entry of entries) {
			const items = await walkEntry(entry, 0);
			collected = collected.concat(items);
		}
	} else {
		const files = dataTransfer && dataTransfer.files ? Array.prototype.slice.call(dataTransfer.files) : [];
		files.forEach(function (file) {
			collected.push({ file: file, depth: 0 });
		});
	}

	const records = [];
	collected.forEach(function (item) {
		const file = item.file;
		if (!file || !file.path) {
			return;
		}

		const baseDir = item.depth > 0 ? baseDirFor(file, item.depth) : path.dirname(file.path);

		if (!commentRemover.isSupported(file.path)) {
			addCopyRoot(baseDir);
			return;
		}
		records.push(makeRecord(file.path, baseDir));
	});

	addRecords(records);
	updateOutputTarget();

	if (!records.length) {
		flashFoot('没有可处理的受支持文件');
	}
}

function flashInputError(message) {
	flashFoot(message);
}

/* 事件绑定 */
els.btnAddFiles.on('click', function () {
	els.inputFiles[0].click();
});

els.btnAddFolder.on('click', function () {
	els.inputFolder[0].click();
});

els.btnClear.on('click', function () {
	clearAll();
});

els.dropzone.on('click', function () {
	els.inputFiles[0].click();
});

els.dropzone.on('keydown', function (event) {
	if (event.key === 'Enter' || event.key === ' ') {
		event.preventDefault();
		els.inputFiles[0].click();
	}
});

els.inputFiles.on('change', function () {
	const fileList = Array.prototype.slice.call(this.files || []);
	els.inputFiles.val('');
	if (fileList.length) {
		loadFiles(fileList);
	}
});

els.inputFolder.on('change', function () {
	const fileList = Array.prototype.slice.call(this.files || []);
	els.inputFolder.val('');
	if (!fileList.length) {
		return;
	}
	const rootDir = getRootDir(fileList);
	if (rootDir) {
		loadFolder(rootDir);
	} else {
		flashInputError('无法获取文件夹路径');
	}
});

els.btnStart.on('click', function () {
	if (state.running) {
		requestCancel();
	} else {
		startProcess();
	}
});

els.fileList.on('click', '.row-remove', function (event) {
	event.stopPropagation();
	if (state.running) {
		return;
	}
	const row = $(this).closest('.file-row');
	const index = parseInt(row.attr('data-index'), 10);
	if (Number.isNaN(index)) {
		return;
	}
	state.files.splice(index, 1);
	state.lastSummary = '';
	renderFileList();
	updateFootStatus();
});

$(document).on('dragover drop', function (event) {
	event.preventDefault();
});

let dragDepth = 0;

els.dropzone.on('dragenter', function (event) {
	event.preventDefault();
	dragDepth++;
	els.dropzone.addClass('dragging');
});

els.dropzone.on('dragover', function (event) {
	event.preventDefault();
});

els.dropzone.on('dragleave', function (event) {
	event.preventDefault();
	dragDepth--;
	if (dragDepth <= 0) {
		dragDepth = 0;
		els.dropzone.removeClass('dragging');
	}
});

els.dropzone.on('drop', function (event) {
	event.preventDefault();
	dragDepth = 0;
	els.dropzone.removeClass('dragging');
	if (state.running) {
		return;
	}
	handleDrop(event.originalEvent.dataTransfer).catch(function (err) {
		flashFoot('拖拽解析失败：' + err.message);
	});
});

renderFileList();
updateFootStatus();