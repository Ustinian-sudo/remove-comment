'use strict';

const path = require('path');
const acorn = require('acorn');
const postcss = require('postcss');
const htmlparser2 = require('htmlparser2');

const SUPPORTED_EXTENSIONS = ['.js', '.css', '.html', '.htm', '.php', '.ini', '.sql'];

const EXT_LABELS = {
	'.js': 'JavaScript',
	'.css': 'CSS',
	'.html': 'HTML',
	'.htm': 'HTML',
	'.php': 'PHP',
	'.ini': 'INI',
	'.sql': 'SQL'
};

function isSupported(filePath) {
	return SUPPORTED_EXTENSIONS.indexOf(path.extname(filePath).toLowerCase()) !== -1;
}

/**
 * 根据文件扩展名移除源码中的注释
 * @param {string} source 源码文本（不含 BOM）
 * @param {string} ext 扩展名，如 ".js"
 * @returns {{code: string, removed: number}}
 */
function removeComments(source, ext) {
	const type = String(ext || '').replace(/^\./, '').toLowerCase();
	switch (type) {
		case 'js':
			return removeJsComments(source);
		case 'css':
			return removeCssComments(source);
		case 'html':
		case 'htm':
			return removeHtmlComments(source);
		case 'php':
			return removePhpComments(source);
		case 'ini':
			return removeIniComments(source);
		case 'sql':
			return removeSqlComments(source);
		default:
			throw new Error('不支持的文件类型：' + ext);
	}
}

/**
 * 依据注释在源码中的区间删除注释，整行注释保留为空行
 */
function stripRanges(source, ranges) {
	const list = (ranges || []).filter(function (range) {
		return range && range.end > range.start;
	});
	if (!list.length) {
		return { code: source, removed: 0 };
	}

	list.sort(function (a, b) {
		return a.start - b.start || a.end - b.end;
	});

	const merged = [];
	for (const range of list) {
		const last = merged[merged.length - 1];
		if (last && range.start <= last.end) {
			last.end = Math.max(last.end, range.end);
		} else {
			merged.push({ start: range.start, end: range.end });
		}
	}

	let out = '';
	let cursor = 0;

	for (const range of merged) {
		if (range.start < cursor) {
			continue;
		}

		const start = range.start;
		let end = range.end;
		const lineStart = source.lastIndexOf('\n', start - 1) + 1;
		const lineBreak = source.indexOf('\n', end);
		const lineEnd = lineBreak === -1 ? source.length : lineBreak;
		const before = source.slice(lineStart, start);
		const after = source.slice(end, lineEnd);

		// 整行只有注释时，保留该行的换行符，使注释行变为空行
		if (/^\s*$/.test(before) && /^\s*$/.test(after)) {
			out += source.slice(cursor, lineStart);

			const removed = source.slice(lineStart, lineBreak === -1 ? source.length : lineBreak);
			out += removed.replace(/[^\r\n]/g, '');

			if (lineBreak === -1) {
				cursor = source.length;
			} else {
				out += '\n';
				cursor = lineBreak + 1;
			}
			continue;
		}

		out += source.slice(cursor, start);

		if (/\S/.test(after)) {
			// 注释处于代码中间，替换为一个空格避免前后 token 粘连
			const prev = out ? out[out.length - 1] : '';
			if (/\S/.test(prev)) {
				out += ' ';
			}
		} else {
			// 行尾注释：去掉注释前的行尾空白，并吞掉注释后的空白
			out = out.replace(/[ \t]+$/, '');
			while (end < source.length && (source[end] === ' ' || source[end] === '\t')) {
				end++;
			}
		}
		cursor = end;
	}

	out += source.slice(cursor);
	return { code: out, removed: list.length };
}

function collectJsRanges(source) {
	const baseOptions = {
		ecmaVersion: 'latest',
		allowHashBang: true,
		allowReturnOutsideFunction: true,
		allowAwaitOutsideFunction: true,
		allowSuperOutsideMethod: true,
		allowImportExportEverywhere: true
	};

	let lastError = null;
	for (const sourceType of ['module', 'script']) {
		const comments = [];
		try {
			acorn.parse(source, Object.assign({}, baseOptions, {
				sourceType: sourceType,
				onComment: comments
			}));
			return comments;
		} catch (err) {
			lastError = err;
		}
	}

	throw new Error('JavaScript 语法解析失败：' + lastError.message);
}

function removeJsComments(source) {
	return stripRanges(source, collectJsRanges(source));
}

function collectCssRanges(source) {
	const ranges = [];
	const root = postcss.parse(source);
	root.walkComments(function (node) {
		if (!node.source || !node.source.start || !node.source.end) {
			return;
		}
		ranges.push({
			start: node.source.start.offset,
			end: node.source.end.offset
		});
	});
	return ranges;
}

function collectCssRangesFallback(source) {
	const ranges = [];
	let i = 0;

	while (i < source.length) {
		const ch = source[i];

		if (ch === '"' || ch === "'") {
			const quote = ch;
			i++;
			while (i < source.length) {
				if (source[i] === '\\') {
					i += 2;
					continue;
				}
				if (source[i] === quote) {
					i++;
					break;
				}
				i++;
			}
			continue;
		}

		if (ch === '/' && source[i + 1] === '*') {
			const close = source.indexOf('*/', i + 2);
			const end = close === -1 ? source.length : close + 2;
			ranges.push({ start: i, end: end });
			i = end;
			continue;
		}

		i++;
	}

	return ranges;
}

function collectCssRangesSafe(source) {
	try {
		return collectCssRanges(source);
	} catch (err) {
		return collectCssRangesFallback(source);
	}
}

function removeCssComments(source) {
	return stripRanges(source, collectCssRanges(source));
}

function isJavaScriptBlock(attrs) {
	const type = String((attrs && attrs.type) || '').trim().toLowerCase();
	if (!type) {
		return true;
	}
	return type === 'module' || type.indexOf('javascript') !== -1 || type.indexOf('ecmascript') !== -1;
}

function collectCssWrapperRanges(source) {
	const ranges = [];
	let i = 0;

	while (i < source.length) {
		const ch = source[i];

		if (ch === '"' || ch === "'") {
			const quote = ch;
			i++;
			while (i < source.length) {
				if (source[i] === '\\') {
					i += 2;
					continue;
				}
				if (source[i] === quote) {
					i++;
					break;
				}
				i++;
			}
			continue;
		}

		if (ch === '/' && source[i + 1] === '*') {
			const close = source.indexOf('*/', i + 2);
			i = close === -1 ? source.length : close + 2;
			continue;
		}

		if (source.startsWith('<!--', i)) {
			ranges.push({ start: i, end: i + 4 });
			i += 4;
			continue;
		}

		if (source.startsWith('-->', i)) {
			ranges.push({ start: i, end: i + 3 });
			i += 3;
			continue;
		}

		i++;
	}

	return ranges;
}

function addInlineCommentRanges(content, offset, kind, attrs, ranges) {
	if (!content.trim()) {
		return;
	}

	let parseContent = content;
	if (kind === 'style') {
		// 兼容 <style> 内容被 HTML 注释包裹的旧写法，保持偏移不变
		parseContent = content.replace(/<!--|-->/g, function (match) {
			return ' '.repeat(match.length);
		});

		collectCssWrapperRanges(content).forEach(function (range) {
			ranges.push({ start: offset + range.start, end: offset + range.end });
		});
	}

	try {
		const innerRanges = kind === 'style'
			? collectCssRangesSafe(parseContent)
			: (isJavaScriptBlock(attrs) ? collectJsRanges(content) : []);

		innerRanges.forEach(function (range) {
			ranges.push({ start: offset + range.start, end: offset + range.end });
		});
	} catch (err) {
		// 内联脚本或样式语法不合法时跳过，避免影响整个文件
	}
}

function collectHtmlRanges(source, from, to, ranges, includeComments) {
	if (to <= from) {
		return;
	}

	const segment = source.slice(from, to);
	let block = null;

	const parser = new htmlparser2.Parser({
		oncomment: function () {
			if (includeComments !== false && parser.startIndex >= 0 && parser.endIndex >= parser.startIndex) {
				ranges.push({ start: from + parser.startIndex, end: from + parser.endIndex + 1 });
			}
		},
		onopentag: function (name, attrs) {
			if (name === 'script' || name === 'style') {
				block = {
					name: name,
					attrs: attrs,
					start: parser.endIndex + 1
				};
			}
		},
		onclosetag: function (name) {
			if (!block || block.name !== name) {
				return;
			}

			const end = parser.startIndex;
			if (end > block.start) {
				addInlineCommentRanges(segment.slice(block.start, end), from + block.start, block.name, block.attrs, ranges);
			}
			block = null;
		}
	}, {
		withStartIndices: true,
		withEndIndices: true,
		recognizeSelfClosing: true
	});

	parser.write(segment);
	parser.end();
}

function removeHtmlComments(source) {
	const ranges = [];
	collectHtmlRanges(source, 0, source.length, ranges, true);
	return stripRanges(source, ranges);
}

const PHP_TOKEN_RE = /(['"])(?:\\.|(?!\1)[\s\S])*\1|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|(?:\/\/|#(?!\[))[^\n]*?(?=\?>|\n|$)|\?>/g;

/**
 * 将 PHP 片段替换为等长、保留换行的占位符
 * 避免内联 script 中的 PHP 输出位置导致 JS 解析失败
 */
function maskPhpSegments(source, segments) {
	const chars = source.split('');
	const placeholder = ' php0';

	segments.forEach(function (segment) {
		let index = 0;
		for (let i = segment.start; i < segment.end; i++) {
			const ch = source[i];
			if (ch === '\n' || ch === '\r') {
				continue;
			}
			if (index < placeholder.length) {
				chars[i] = placeholder[index++];
			} else {
				chars[i] = ' ';
			}
		}
	});

	return chars.join('');
}

function removePhpComments(source) {
	const ranges = [];
	const segments = [];
	const tagRe = /<\?(?!xml)(?:php\b|=)?/gi;
	let cursor = 0;
	let match;

	while ((match = tagRe.exec(source))) {
		collectHtmlCommentRanges(source, cursor, match.index, ranges);
		const phpStart = match.index + match[0].length;
		const phpEnd = scanPhpSegment(source, phpStart, ranges);
		segments.push({ start: match.index, end: phpEnd });
		cursor = phpEnd;
		tagRe.lastIndex = phpEnd;
	}
	collectHtmlCommentRanges(source, cursor, source.length, ranges);

	if (segments.length) {
		collectHtmlRanges(maskPhpSegments(source, segments), 0, source.length, ranges, false);
	} else {
		collectHtmlRanges(source, 0, source.length, ranges, false);
	}

	return stripRanges(source, ranges);
}

function scanPhpSegment(source, start, ranges) {
	PHP_TOKEN_RE.lastIndex = start;
	let match;

	while ((match = PHP_TOKEN_RE.exec(source))) {
		const token = match[0];
		if (token === '?>') {
			return match.index + token.length;
		}
		if (token.startsWith('/*') || token.startsWith('//') || (token.startsWith('#') && !token.startsWith('#['))) {
			ranges.push({ start: match.index, end: match.index + token.length });
		}
	}

	return source.length;
}

function collectHtmlCommentRanges(source, from, to, ranges) {
	if (to <= from) {
		return;
	}
	const segment = source.slice(from, to);
	const re = /<!--[\s\S]*?-->/g;
	let match;
	while ((match = re.exec(segment))) {
		ranges.push({ start: from + match.index, end: from + match.index + match[0].length });
	}
}

function removeIniComments(source) {
	const ranges = [];
	let pos = 0;

	while (pos <= source.length) {
		const lineBreak = source.indexOf('\n', pos);
		const lineEnd = lineBreak === -1 ? source.length : lineBreak;
		let quote = '';
		let beforeBlank = true;

		for (let i = pos; i < lineEnd; i++) {
			const ch = source[i];

			if (quote) {
				if (ch === quote) {
					quote = '';
				}
				continue;
			}

			if (ch === '"' || ch === "'") {
				quote = ch;
				beforeBlank = false;
				continue;
			}

			if (ch === ';' || ch === '#') {
				const isComment = ch === '#'
					? beforeBlank
					: (i === pos || beforeBlank || /\s/.test(source[i - 1]));
				if (isComment) {
					ranges.push({ start: i, end: lineEnd });
					break;
				}
			}

			if (!/\s/.test(ch)) {
				beforeBlank = false;
			}
		}

		if (lineBreak === -1) {
			break;
		}
		pos = lineBreak + 1;
	}

	return stripRanges(source, ranges);
}

function removeSqlComments(source) {
	const ranges = [];
	const length = source.length;
	let i = 0;

	while (i < length) {
		const ch = source[i];

		if (ch === "'" || ch === '"' || ch === '`') {
			const quote = ch;
			i++;
			while (i < length) {
				if (quote !== '`' && source[i] === '\\') {
					i += 2;
					continue;
				}
				if (source[i] === quote) {
					if (source[i + 1] === quote) {
						i += 2;
						continue;
					}
					i++;
					break;
				}
				i++;
			}
			continue;
		}

		if (ch === '-' && source[i + 1] === '-') {
			const lineStart = source.lastIndexOf('\n', i - 1) + 1;
			const onlyBlankBefore = /^\s*$/.test(source.slice(lineStart, i));
			const next = source[i + 2];
			if (onlyBlankBefore || next === undefined || /\s/.test(next)) {
				let lineBreak = source.indexOf('\n', i);
				if (lineBreak === -1) {
					lineBreak = length;
				}
				ranges.push({ start: i, end: lineBreak });
				i = lineBreak;
				continue;
			}
		}

		if (ch === '#') {
			const lineStart = source.lastIndexOf('\n', i - 1) + 1;
			if (/^\s*$/.test(source.slice(lineStart, i))) {
				let lineBreak = source.indexOf('\n', i);
				if (lineBreak === -1) {
					lineBreak = length;
				}
				ranges.push({ start: i, end: lineBreak });
				i = lineBreak;
				continue;
			}
		}

		if (ch === '/' && source[i + 1] === '*') {
			const close = source.indexOf('*/', i + 2);
			const end = close === -1 ? length : close + 2;
			const isHint = source[i + 2] === '!' || source[i + 2] === '+';
			if (!isHint) {
				ranges.push({ start: i, end: end });
			}
			i = end;
			continue;
		}

		i++;
	}

	return stripRanges(source, ranges);
}

module.exports = {
	SUPPORTED_EXTENSIONS: SUPPORTED_EXTENSIONS,
	EXT_LABELS: EXT_LABELS,
	isSupported: isSupported,
	removeComments: removeComments
};
