'use strict';

const fs = require('fs');
const path = require('path');

const IGNORED_DIRS = ['node_modules', '.git', '.svn', '.hg', '.idea', '.vscode', 'dist', 'build', 'out'];

/**
 * 递归扫描目录下指定扩展名的文件
 * @param {string} rootDir 根目录
 * @param {{ignoreDirs?: boolean, supportedExtensions?: string[]}} options
 * @returns {{absPath: string, relPath: string}[]}
 */
function walkFiles(rootDir, options) {
	const opts = options || {};
	const ignoreDirs = opts.ignoreDirs !== false;
	const extensions = opts.supportedExtensions || [];
	const results = [];

	scan(rootDir, '');

	function scan(dir, relDir) {
		let entries;
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch (err) {
			return;
		}

		for (const entry of entries) {
			const absPath = path.join(dir, entry.name);
			const relPath = relDir ? path.join(relDir, entry.name) : entry.name;

			if (entry.isDirectory()) {
				if (ignoreDirs && IGNORED_DIRS.indexOf(entry.name.toLowerCase()) !== -1) {
					continue;
				}
				scan(absPath, relPath);
			} else if (entry.isFile()) {
				const ext = path.extname(entry.name).toLowerCase();
				if (extensions.indexOf(ext) !== -1) {
					results.push({ absPath: absPath, relPath: relPath });
				}
			}
		}
	}

	return results;
}

/**
 * 递归删除文件或目录
 * @param {string} target 目标路径
 */
async function removePath(target) {
	let stat;

	try {
		stat = await fs.promises.lstat(target);
	} catch (err) {
		return;
	}

	if (stat.isDirectory()) {
		const entries = await fs.promises.readdir(target);
		for (const name of entries) {
			await removePath(path.join(target, name));
		}
		await fs.promises.rmdir(target);
		return;
	}

	await fs.promises.unlink(target);
}

/**
 * 递归复制目录
 * @param {string} source 源目录
 * @param {string} target 目标目录
 */
async function copyDirectory(source, target) {
	await fs.promises.mkdir(target, { recursive: true });
	const entries = await fs.promises.readdir(source);

	for (const name of entries) {
		const src = path.join(source, name);
		const dest = path.join(target, name);
		const stat = await fs.promises.lstat(src);

		if (stat.isDirectory()) {
			await copyDirectory(src, dest);
			continue;
		}

		if (stat.isSymbolicLink()) {
			try {
				const link = await fs.promises.readlink(src);
				await fs.promises.symlink(link, dest);
			} catch (err) {
				try {
					await fs.promises.copyFile(src, dest);
				} catch (copyErr) {
					// 跳过无法复制的链接
				}
			}
			continue;
		}

		await fs.promises.copyFile(src, dest);
	}
}

/**
 * 获取应用源码目录
 * @returns {string}
 */
function resolveSrcDir() {
	const search = typeof window !== 'undefined' && window.location ? window.location.search : '';
	const fromQuery = new URLSearchParams(search).get('src');
	if (fromQuery) {
		return fromQuery;
	}
	return path.resolve(process.cwd(), 'src');
}

module.exports = {
	walkFiles: walkFiles,
	removePath: removePath,
	copyDirectory: copyDirectory,
	resolveSrcDir: resolveSrcDir
};
