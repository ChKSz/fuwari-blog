import crypto from "node:crypto";

const DEFAULT_REPO = "ChKSz/fuwari-blog";
const DEFAULT_BRANCH = "main";
const POSTS_DIR = "src/content/posts";
const IMAGES_DIR = "src/content/posts/assets/images";
const SESSION_COOKIE = "fuwari_admin_session";
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB binary limit (fits Vercel 4.5MB payload)

const MIME_BY_EXT = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
	".avif": "image/avif",
	".svg": "image/svg+xml",
};

const EXT_BY_MIME = {
	"image/png": ".png",
	"image/jpeg": ".jpg",
	"image/webp": ".webp",
	"image/gif": ".gif",
	"image/avif": ".avif",
};

function getConfig() {
	const rawPassword = process.env.ADMIN_PASSWORD || "";
	const adminPassword = rawPassword.replace(/[\r\n]+$/, "");
	const githubToken = (process.env.GITHUB_TOKEN || "").trim();
	const githubRepo = (process.env.GITHUB_REPO || DEFAULT_REPO).trim();
	const githubBranch = (process.env.GITHUB_BRANCH || DEFAULT_BRANCH).trim();

	const missingEnv = [];
	if (!adminPassword) missingEnv.push("ADMIN_PASSWORD");
	if (!githubToken) missingEnv.push("GITHUB_TOKEN");

	const repoMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(githubRepo);
	const owner = repoMatch ? repoMatch[1] : "ChKSz";
	const repo = repoMatch ? repoMatch[2] : "fuwari-blog";

	const sessionSecret = process.env.SESSION_SECRET
		? Buffer.from(process.env.SESSION_SECRET, "utf8")
		: crypto
				.createHmac("sha256", "fuwari-admin-session-v1")
				.update(`${adminPassword}:${githubToken}:${owner}/${repo}`)
				.digest();

	return {
		configured: missingEnv.length === 0,
		missingEnv,
		adminPassword,
		githubToken,
		githubRepo: `${owner}/${repo}`,
		owner,
		repo,
		branch: githubBranch || "main",
		sessionSecret,
	};
}

function safeEqualStrings(a, b) {
	const hashA = crypto.createHash("sha256").update(String(a)).digest();
	const hashB = crypto.createHash("sha256").update(String(b)).digest();
	return crypto.timingSafeEqual(hashA, hashB);
}

function createSessionToken(secret) {
	const now = Math.floor(Date.now() / 1000);
	const payload = {
		sub: "admin",
		iat: now,
		exp: now + SESSION_TTL_SECONDS,
	};
	const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
		"base64url",
	);
	const sig = crypto
		.createHmac("sha256", secret)
		.update(payloadB64)
		.digest("base64url");
	return {
		token: `${payloadB64}.${sig}`,
		expiresAt: payload.exp * 1000,
	};
}

function verifySessionToken(token, secret) {
	if (!token || typeof token !== "string") return false;
	const parts = token.split(".");
	if (parts.length !== 2) return false;
	const [payloadB64, providedSig] = parts;
	const expectedSig = crypto
		.createHmac("sha256", secret)
		.update(payloadB64)
		.digest("base64url");

	const bufA = Buffer.from(providedSig, "utf8");
	const bufB = Buffer.from(expectedSig, "utf8");
	if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
		return false;
	}

	try {
		const payload = JSON.parse(
			Buffer.from(payloadB64, "base64url").toString("utf8"),
		);
		const now = Math.floor(Date.now() / 1000);
		return payload.sub === "admin" && Number(payload.exp) > now;
	} catch {
		return false;
	}
}

function parseCookies(cookieHeader) {
	const out = {};
	if (!cookieHeader || typeof cookieHeader !== "string") return out;
	for (const segment of cookieHeader.split(";")) {
		const idx = segment.indexOf("=");
		if (idx === -1) continue;
		const key = segment.slice(0, idx).trim();
		const val = segment.slice(idx + 1).trim();
		if (key) {
			try {
				out[key] = decodeURIComponent(val);
			} catch {
				out[key] = val;
			}
		}
	}
	return out;
}

function isHttpsRequest(req) {
	const proto = req.headers["x-forwarded-proto"];
	if (typeof proto === "string") {
		return proto.split(",")[0].trim() === "https";
	}
	return process.env.VERCEL === "1";
}

function buildSessionCookie(req, token, maxAgeSeconds) {
	const attrs = [
		`${SESSION_COOKIE}=${encodeURIComponent(token)}`,
		"Path=/api",
		"HttpOnly",
		"SameSite=Strict",
		`Max-Age=${maxAgeSeconds}`,
	];
	if (isHttpsRequest(req)) {
		attrs.push("Secure");
	}
	return attrs.join("; ");
}

function isAuthenticated(req, config) {
	if (!config.configured) return false;
	const cookies = parseCookies(req.headers.cookie);
	if (verifySessionToken(cookies[SESSION_COOKIE], config.sessionSecret)) {
		return true;
	}
	const authHeader = req.headers.authorization;
	if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
		return verifySessionToken(authHeader.slice(7).trim(), config.sessionSecret);
	}
	return false;
}

function verifySameOrigin(req) {
	const origin = req.headers.origin;
	if (!origin) return true;
	try {
		const originHost = new URL(origin).host;
		const rawHost = req.headers["x-forwarded-host"] || req.headers.host || "";
		const targetHost = String(rawHost).split(",")[0].trim();
		return Boolean(targetHost) && originHost === targetHost;
	} catch {
		return false;
	}
}

async function readJsonBody(req) {
	if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
		return req.body;
	}
	if (typeof req.body === "string") {
		return req.body ? JSON.parse(req.body) : {};
	}
	if (Buffer.isBuffer(req.body)) {
		const text = req.body.toString("utf8");
		return text ? JSON.parse(text) : {};
	}

	const chunks = [];
	let total = 0;
	const limit = 6 * 1024 * 1024;
	for await (const chunk of req) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		total += buf.length;
		if (total > limit) {
			const err = new Error("请求体过大，请压缩图片后重试");
			err.statusCode = 413;
			throw err;
		}
		chunks.push(buf);
	}
	const raw = Buffer.concat(chunks).toString("utf8");
	return raw ? JSON.parse(raw) : {};
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
	res.statusCode = statusCode;
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	res.setHeader("Cache-Control", "no-store, max-age=0");
	res.setHeader("X-Content-Type-Options", "nosniff");
	for (const [k, v] of Object.entries(extraHeaders)) {
		res.setHeader(k, v);
	}
	res.end(JSON.stringify(payload));
}

function encodeRepoPath(repoPath) {
	return repoPath
		.split("/")
		.filter(Boolean)
		.map((part) => encodeURIComponent(part))
		.join("/");
}

async function githubFetch(config, apiPath, options = {}) {
	const url = apiPath.startsWith("https://")
		? apiPath
		: `https://api.github.com${apiPath}`;
	const headers = {
		Authorization: `Bearer ${config.githubToken}`,
		Accept: options.accept || "application/vnd.github+json",
		"X-GitHub-Api-Version": "2022-11-28",
		"User-Agent": "Fuwari-Admin-Studio/1.0",
		...(options.headers || {}),
	};
	if (options.body !== undefined) {
		headers["Content-Type"] = "application/json; charset=utf-8";
	}
	return fetch(url, {
		method: options.method || "GET",
		headers,
		body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
	});
}

function unquoteYamlScalar(raw) {
	const trimmed = raw.trim();
	if (!trimmed) return "";
	if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
		return trimmed.slice(1, -1).replace(/''/g, "'");
	}
	if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
		try {
			return JSON.parse(trimmed);
		} catch {
			return trimmed.slice(1, -1);
		}
	}
	// Strip trailing inline YAML comment for unquoted values (when preceded by whitespace)
	const commentIdx = trimmed.search(/\s+#/);
	return (commentIdx !== -1 ? trimmed.slice(0, commentIdx) : trimmed).trim();
}

function parseInlineYamlArray(raw) {
	const inner = raw.trim().slice(1, -1).trim();
	if (!inner) return [];
	const items = [];
	let current = "";
	let quote = null;

	for (let i = 0; i < inner.length; i += 1) {
		const ch = inner[i];
		if (quote) {
			if (quote === "'" && ch === "'" && inner[i + 1] === "'") {
				current += "'";
				i += 1;
				continue;
			}
			if (quote === '"' && ch === "\\" && i + 1 < inner.length) {
				current += inner[i + 1];
				i += 1;
				continue;
			}
			if (ch === quote) {
				quote = null;
				continue;
			}
			current += ch;
		} else {
			if (ch === "'" || ch === '"') {
				quote = ch;
				continue;
			}
			if (ch === ",") {
				const cleaned = current.trim();
				if (cleaned) items.push(cleaned);
				current = "";
				continue;
			}
			current += ch;
		}
	}
	const tail = current.trim();
	if (tail) items.push(tail);
	return items;
}

function normalizeDateString(val) {
	if (!val) return "";
	const str = String(val).trim();
	const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(str);
	if (match) {
		return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
	}
	const parsed = new Date(str);
	if (!Number.isNaN(parsed.getTime())) {
		return parsed.toISOString().slice(0, 10);
	}
	return "";
}

export function parseMarkdownPost(rawContent) {
	const normalized = String(rawContent || "")
		.replace(/^\uFEFF/, "")
		.replace(/\r\n/g, "\n");
	const fmMatch = /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/.exec(normalized);

	const data = {};
	let body = normalized;

	if (fmMatch) {
		const yamlBlock = fmMatch[1];
		body = normalized.slice(fmMatch[0].length);
		const lines = yamlBlock.split("\n");
		let currentListKey = null;

		for (const line of lines) {
			if (!line.trim() || line.trim().startsWith("#")) {
				continue;
			}
			const listItemMatch = /^\s*-\s+(.*)$/.exec(line);
			if (listItemMatch && currentListKey) {
				data[currentListKey].push(unquoteYamlScalar(listItemMatch[1]));
				continue;
			}

			const kvMatch = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
			if (!kvMatch) {
				currentListKey = null;
				continue;
			}

			const [, key, rawVal] = kvMatch;
			const trimmedVal = rawVal.trim();
			if (trimmedVal === "") {
				data[key] = "";
				currentListKey = key;
				// Convert to array lazily if next line starts with `- `
				continue;
			}

			currentListKey = null;
			if (trimmedVal.startsWith("[") && trimmedVal.endsWith("]")) {
				data[key] = parseInlineYamlArray(trimmedVal);
			} else {
				data[key] = unquoteYamlScalar(trimmedVal);
			}
		}

		// Fix keys where empty value was followed by list items
		for (const [k, v] of Object.entries(data)) {
			if (Array.isArray(v)) continue;
			if (k === "tags" && v === "") {
				data[k] = [];
			}
		}
	}

	// Fix case where `tags:\n  - a` started with `data.tags = ""`
	if (fmMatch) {
		const lines = fmMatch[1].split("\n");
		let listKey = null;
		for (const line of lines) {
			const kvMatch = /^([A-Za-z0-9_-]+)\s*:\s*$/.exec(line);
			if (kvMatch) {
				listKey = kvMatch[1];
				continue;
			}
			const itemMatch = /^\s+-\s+(.*)$/.exec(line);
			if (itemMatch && listKey) {
				if (!Array.isArray(data[listKey])) data[listKey] = [];
				data[listKey].push(unquoteYamlScalar(itemMatch[1]));
				continue;
			}
			if (line.trim()) {
				listKey = null;
			}
		}
	}

	const rawDraft = data.draft;
	const draft = rawDraft === true || String(rawDraft).toLowerCase() === "true";

	const tags = Array.isArray(data.tags)
		? data.tags.map((t) => String(t).trim()).filter(Boolean)
		: typeof data.tags === "string" && data.tags.trim()
			? data.tags
					.split(",")
					.map((t) => t.trim())
					.filter(Boolean)
			: [];

	const frontmatter = {
		title: String(data.title || "").trim(),
		published: normalizeDateString(data.published),
		updated: normalizeDateString(data.updated),
		description: String(data.description || ""),
		image: String(data.image || "").trim(),
		tags,
		category:
			data.category === "null" ||
			data.category === null ||
			data.category === undefined
				? ""
				: String(data.category).trim(),
		draft,
		lang: String(data.lang ?? data.language ?? "").trim(),
	};

	return { frontmatter, body };
}

function yamlSingleQuote(str) {
	const cleaned = String(str ?? "")
		.replace(/[\r\n]+/g, " ")
		.trim();
	return `'${cleaned.replace(/'/g, "''")}'`;
}

function isValidCalendarDate(ymd) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
	const [y, m, d] = ymd.split("-").map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d));
	return (
		dt.getUTCFullYear() === y &&
		dt.getUTCMonth() === m - 1 &&
		dt.getUTCDate() === d
	);
}

export function serializeMarkdownPost(frontmatter, body) {
	const title = String(frontmatter.title || "").trim();
	if (!title) {
		const err = new Error("文章标题不能为空");
		err.statusCode = 400;
		throw err;
	}

	const today = new Date().toISOString().slice(0, 10);
	const published = normalizeDateString(frontmatter.published) || today;
	if (!isValidCalendarDate(published)) {
		const err = new Error("发布日期格式无效，请使用 YYYY-MM-DD");
		err.statusCode = 400;
		throw err;
	}

	const updated = normalizeDateString(frontmatter.updated);
	if (frontmatter.updated && !isValidCalendarDate(updated)) {
		const err = new Error("更新日期格式无效，请使用 YYYY-MM-DD");
		err.statusCode = 400;
		throw err;
	}

	const tags = Array.isArray(frontmatter.tags)
		? [
				...new Set(
					frontmatter.tags.map((t) => String(t).trim()).filter(Boolean),
				),
			]
		: [];
	const tagsYaml =
		tags.length > 0 ? `[${tags.map(yamlSingleQuote).join(", ")}]` : "[]";

	const lines = [
		"---",
		`title: ${yamlSingleQuote(title)}`,
		`published: ${published}`,
	];
	if (updated) {
		lines.push(`updated: ${updated}`);
	}
	lines.push(`description: ${yamlSingleQuote(frontmatter.description || "")}`);
	lines.push(`image: ${yamlSingleQuote(frontmatter.image || "")}`);
	lines.push(`tags: ${tagsYaml}`);
	lines.push(`category: ${yamlSingleQuote(frontmatter.category || "")}`);
	lines.push(`draft: ${Boolean(frontmatter.draft)}`);
	lines.push(`lang: ${yamlSingleQuote(frontmatter.lang || "")}`);
	lines.push("---");

	const normalizedBody = String(body || "")
		.replace(/\r\n/g, "\n")
		.replace(/^\n+/, "");
	return `${lines.join("\n")}\n\n${normalizedBody.trimEnd()}\n`;
}

function summarizeBody(body) {
	const plain = String(body || "")
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[[^\]]*]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
		.replace(/<[^>]+>/g, " ")
		.replace(/^[#>*\-\d.\s]+/gm, " ")
		.replace(/\s+/g, " ")
		.trim();

	const cjkMatches = plain.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g);
	const latinMatches = plain
		.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ")
		.match(/[A-Za-z0-9_]+/g);
	const words =
		(cjkMatches ? cjkMatches.length : 0) +
		(latinMatches ? latinMatches.length : 0);

	return {
		excerpt: plain.slice(0, 120),
		words,
	};
}

function sanitizePostPath(slugOrPath) {
	let cleaned = String(slugOrPath || "")
		.trim()
		.replace(/\\/g, "/")
		.replace(/^\/+/, "");

	if (cleaned.startsWith(`${POSTS_DIR}/`)) {
		cleaned = cleaned.slice(POSTS_DIR.length + 1);
	}
	cleaned = cleaned.replace(/^\/+|\/+$/g, "");

	if (!cleaned) {
		const err = new Error("文件名（Slug）不能为空");
		err.statusCode = 400;
		throw err;
	}

	if (!/\.(md|mdx)$/i.test(cleaned)) {
		cleaned += ".md";
	}

	const segments = cleaned.split("/");
	for (const seg of segments) {
		const hasControlChar = [...seg].some((ch) => ch.charCodeAt(0) < 32);
		if (
			!seg ||
			seg === "." ||
			seg === ".." ||
			hasControlChar ||
			/[<>:"|?*]/.test(seg)
		) {
			const err = new Error("文件名包含非法字符");
			err.statusCode = 400;
			throw err;
		}
	}

	if (segments[0].toLowerCase() === "assets") {
		const err = new Error("文件名不能位于 assets 目录下");
		err.statusCode = 400;
		throw err;
	}

	const repoPath = `${POSTS_DIR}/${segments.join("/")}`;
	const slug = segments.join("/").replace(/\.(md|mdx)$/i, "");
	return { repoPath, slug, filename: segments.join("/") };
}

function computeGitBlobSha(contentUtf8) {
	const buf = Buffer.from(contentUtf8, "utf8");
	return crypto
		.createHash("sha1")
		.update(`blob ${buf.length}\0`)
		.update(buf)
		.digest("hex");
}

async function listPostsViaGraphQL(config) {
	const query = `
		query ListBlogPosts($owner: String!, $repo: String!, $expr: String!) {
			repository(owner: $owner, name: $repo) {
				object(expression: $expr) {
					... on Tree {
						entries {
							name
							type
							oid
							object {
								... on Blob {
									text
									isBinary
								}
								... on Tree {
									entries {
										name
										type
										oid
										object {
											... on Blob {
												text
												isBinary
											}
										}
									}
								}
							}
						}
					}
				}
			}
		}
	`;

	const resp = await githubFetch(config, "/graphql", {
		method: "POST",
		body: {
			query,
			variables: {
				owner: config.owner,
				repo: config.repo,
				expr: `${config.branch}:${POSTS_DIR}`,
			},
		},
	});

	if (!resp.ok) {
		throw new Error(`GraphQL HTTP ${resp.status}`);
	}
	const json = await resp.json();
	if (json.errors || !json.data?.repository?.object?.entries) {
		throw new Error("GraphQL tree unavailable");
	}

	const rawFiles = [];
	for (const entry of json.data.repository.object.entries) {
		if (
			entry.type === "blob" &&
			/\.(md|mdx)$/i.test(entry.name) &&
			!entry.object?.isBinary
		) {
			rawFiles.push({
				filename: entry.name,
				path: `${POSTS_DIR}/${entry.name}`,
				sha: entry.oid,
				text: entry.object?.text || "",
			});
		} else if (
			entry.type === "tree" &&
			entry.name !== "assets" &&
			Array.isArray(entry.object?.entries)
		) {
			for (const sub of entry.object.entries) {
				if (
					sub.type === "blob" &&
					/\.(md|mdx)$/i.test(sub.name) &&
					!sub.object?.isBinary
				) {
					rawFiles.push({
						filename: `${entry.name}/${sub.name}`,
						path: `${POSTS_DIR}/${entry.name}/${sub.name}`,
						sha: sub.oid,
						text: sub.object?.text || "",
					});
				}
			}
		}
	}
	return rawFiles;
}

async function listPostsViaRest(config) {
	const dirResp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/contents/${encodeRepoPath(POSTS_DIR)}?ref=${encodeURIComponent(config.branch)}`,
	);
	if (!dirResp.ok) {
		const detail = await dirResp.text();
		throw new Error(`读取文章目录失败 (${dirResp.status}): ${detail}`);
	}
	const items = await dirResp.json();
	if (!Array.isArray(items)) return [];

	const mdItems = items.filter(
		(item) => item.type === "file" && /\.(md|mdx)$/i.test(item.name),
	);

	return Promise.all(
		mdItems.map(async (item) => {
			const fileResp = await githubFetch(
				config,
				`/repos/${config.owner}/${config.repo}/contents/${encodeRepoPath(item.path)}?ref=${encodeURIComponent(config.branch)}`,
			);
			if (!fileResp.ok) {
				return {
					filename: item.name,
					path: item.path,
					sha: item.sha,
					text: "",
				};
			}
			const fileData = await fileResp.json();
			const text = fileData.content
				? Buffer.from(fileData.content, "base64").toString("utf8")
				: "";
			return {
				filename: item.name,
				path: item.path,
				sha: fileData.sha || item.sha,
				text,
			};
		}),
	);
}

async function handleListPosts(config) {
	let files;
	try {
		files = await listPostsViaGraphQL(config);
	} catch {
		files = await listPostsViaRest(config);
	}

	const tagCounts = new Map();
	const categoryCounts = new Map();

	const posts = files.map((file) => {
		const { frontmatter, body } = parseMarkdownPost(file.text);
		const { excerpt, words } = summarizeBody(body);
		const slug = file.filename.replace(/\.(md|mdx)$/i, "");

		if (frontmatter.category) {
			categoryCounts.set(
				frontmatter.category,
				(categoryCounts.get(frontmatter.category) || 0) + 1,
			);
		}
		for (const tag of frontmatter.tags) {
			tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
		}

		return {
			slug,
			filename: file.filename,
			path: file.path,
			sha: file.sha,
			frontmatter: {
				...frontmatter,
				title: frontmatter.title || slug,
			},
			excerpt: frontmatter.description || excerpt,
			words,
		};
	});

	posts.sort((a, b) => {
		const dateA = a.frontmatter.published || "0000-00-00";
		const dateB = b.frontmatter.published || "0000-00-00";
		if (dateA !== dateB) return dateB.localeCompare(dateA);
		return a.slug.localeCompare(b.slug);
	});

	const categories = [...categoryCounts.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([name]) => name);
	const tags = [...tagCounts.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([name]) => name);

	return { posts, categories, tags };
}

async function handleGetPost(config, requestedPath) {
	const { repoPath, slug, filename } = sanitizePostPath(requestedPath);
	const resp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/contents/${encodeRepoPath(repoPath)}?ref=${encodeURIComponent(config.branch)}`,
	);
	if (resp.status === 404) {
		const err = new Error("未找到该文章，可能已被重命名或删除");
		err.statusCode = 404;
		throw err;
	}
	if (!resp.ok) {
		throw new Error(`读取文章失败 (GitHub HTTP ${resp.status})`);
	}

	const data = await resp.json();
	const raw = data.content
		? Buffer.from(data.content, "base64").toString("utf8")
		: "";
	const { frontmatter, body } = parseMarkdownPost(raw);

	return {
		slug,
		filename,
		path: repoPath,
		sha: data.sha,
		frontmatter,
		body,
	};
}

function sanitizeImageFilename(originalName, mimeType) {
	const now = new Date();
	const stamp = [
		now.getFullYear(),
		String(now.getMonth() + 1).padStart(2, "0"),
		String(now.getDate()).padStart(2, "0"),
		String(now.getHours()).padStart(2, "0") +
			String(now.getMinutes()).padStart(2, "0") +
			String(now.getSeconds()).padStart(2, "0"),
	].join("-");

	const rawBase = String(originalName || "image")
		.replace(/\.[^.]+$/, "")
		.replace(/[^A-Za-z0-9_-]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 32);

	const origExtMatch = /(\.[A-Za-z0-9]+)$/.exec(
		String(originalName || "").toLowerCase(),
	);
	const origExt = origExtMatch ? origExtMatch[1] : "";

	let ext = EXT_BY_MIME[mimeType] || "";
	if (!ext && MIME_BY_EXT[origExt] && origExt !== ".svg") {
		ext = origExt;
	}
	if (!ext) {
		ext = ".webp";
	}

	const suffix = crypto.randomBytes(2).toString("hex");
	const base = rawBase || "img";
	return `${stamp}-${base}-${suffix}${ext}`;
}

async function handleUploadImage(config, body) {
	const { filename, contentBase64, mimeType } = body || {};
	if (!contentBase64 || typeof contentBase64 !== "string") {
		const err = new Error("缺少图片数据");
		err.statusCode = 400;
		throw err;
	}

	const cleanBase64 = contentBase64.replace(/^data:[^;]+;base64,/, "").trim();
	const byteLength = Buffer.byteLength(cleanBase64, "base64");
	if (byteLength === 0) {
		const err = new Error("图片内容为空");
		err.statusCode = 400;
		throw err;
	}
	if (byteLength > MAX_IMAGE_BYTES) {
		const err = new Error("单张图片不能超过 4MB，请开启自动压缩后上传");
		err.statusCode = 413;
		throw err;
	}

	const safeMime = EXT_BY_MIME[mimeType] ? mimeType : "image/webp";
	const finalName = sanitizeImageFilename(filename, safeMime);
	const repoPath = `${IMAGES_DIR}/${finalName}`;
	const relativePath = `./assets/images/${finalName}`;

	const blobResp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/git/blobs`,
		{
			method: "POST",
			body: {
				content: cleanBase64,
				encoding: "base64",
			},
		},
	);

	if (!blobResp.ok) {
		const errText = await blobResp.text();
		throw new Error(`上传图片到 GitHub 失败 (${blobResp.status}): ${errText}`);
	}

	const blobData = await blobResp.json();
	return {
		filename: finalName,
		repoPath,
		relativePath,
		blobSha: blobData.sha,
		mimeType: safeMime,
		size: byteLength,
		previewUrl: `/api/cms?action=blob&sha=${encodeURIComponent(blobData.sha)}&mime=${encodeURIComponent(safeMime)}`,
	};
}

async function getExistingFileSha(config, repoPath) {
	const resp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/contents/${encodeRepoPath(repoPath)}?ref=${encodeURIComponent(config.branch)}`,
	);
	if (resp.status === 404) return null;
	if (!resp.ok) {
		throw new Error(`检查文件状态失败 (GitHub HTTP ${resp.status})`);
	}
	const json = await resp.json();
	return json.sha || null;
}

async function handleSavePost(config, payload) {
	const {
		slug: rawSlug,
		originalPath: rawOriginalPath,
		sha: expectedSha,
		frontmatter,
		body,
		pendingBlobs,
		force = false,
	} = payload || {};

	const { repoPath: targetPath, slug, filename } = sanitizePostPath(rawSlug);
	const originalInfo = rawOriginalPath
		? sanitizePostPath(rawOriginalPath)
		: null;
	const isNew = !originalInfo;
	const isRename = Boolean(
		originalInfo && originalInfo.repoPath !== targetPath,
	);

	const markdownContent = serializeMarkdownPost(frontmatter || {}, body || "");

	// Check file conflicts before creating commit
	const targetExistingSha = await getExistingFileSha(config, targetPath);
	if (isNew && targetExistingSha && !force) {
		const err = new Error(
			`文件名 "${filename}" 已存在，请换一个文件名（Slug），或在文章列表中打开它进行编辑`,
		);
		err.statusCode = 409;
		throw err;
	}
	if (isRename && targetExistingSha && !force) {
		const err = new Error(
			`目标文件名 "${filename}" 已存在另一篇文章，请换一个文件名`,
		);
		err.statusCode = 409;
		throw err;
	}
	if (
		!isNew &&
		!isRename &&
		expectedSha &&
		targetExistingSha &&
		targetExistingSha !== expectedSha &&
		!force
	) {
		const err = new Error(
			"该文章在 GitHub 上已有新版本（可能刚刚在其他设备修改过），请刷新后再保存或点击强制覆盖",
		);
		err.statusCode = 409;
		err.code = "SHA_CONFLICT";
		throw err;
	}

	// Fetch current branch HEAD commit & base tree
	const refResp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/git/ref/heads/${encodeURIComponent(config.branch)}`,
	);
	if (!refResp.ok) {
		throw new Error(`获取分支 ${config.branch} 状态失败 (${refResp.status})`);
	}
	const refData = await refResp.json();
	const headCommitSha = refData.object.sha;

	const commitResp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/git/commits/${headCommitSha}`,
	);
	if (!commitResp.ok) {
		throw new Error(`读取最新提交失败 (${commitResp.status})`);
	}
	const commitData = await commitResp.json();
	const baseTreeSha = commitData.tree.sha;

	// Assemble atomic tree update (pending image blobs + markdown post + optional old file removal)
	const treeEntries = [];
	const seenBlobPaths = new Set();

	if (Array.isArray(pendingBlobs)) {
		for (const item of pendingBlobs) {
			if (!item || typeof item !== "object") continue;
			const blobPath = String(item.repoPath || item.path || "").trim();
			const blobSha = String(item.blobSha || item.sha || "").trim();
			if (
				!blobPath.startsWith(`${IMAGES_DIR}/`) ||
				blobPath.includes("..") ||
				!/^[0-9a-f]{40}$/i.test(blobSha) ||
				seenBlobPaths.has(blobPath)
			) {
				continue;
			}
			seenBlobPaths.add(blobPath);
			treeEntries.push({
				path: blobPath,
				mode: "100644",
				type: "blob",
				sha: blobSha,
			});
		}
	}

	treeEntries.push({
		path: targetPath,
		mode: "100644",
		type: "blob",
		content: markdownContent,
	});

	if (isRename && originalInfo) {
		const oldExists = await getExistingFileSha(config, originalInfo.repoPath);
		if (oldExists) {
			treeEntries.push({
				path: originalInfo.repoPath,
				mode: "100644",
				type: "blob",
				sha: null,
			});
		}
	}

	const treeResp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/git/trees`,
		{
			method: "POST",
			body: {
				base_tree: baseTreeSha,
				tree: treeEntries,
			},
		},
	);
	if (!treeResp.ok) {
		const detail = await treeResp.text();
		throw new Error(`创建 Git Tree 失败 (${treeResp.status}): ${detail}`);
	}
	const newTree = await treeResp.json();

	const actionVerb = frontmatter?.draft
		? "draft"
		: isNew
			? "publish"
			: "update";
	const commitTitle = String(frontmatter?.title || slug)
		.replace(/[\r\n]+/g, " ")
		.trim();

	const newCommitResp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/git/commits`,
		{
			method: "POST",
			body: {
				message: `post(${actionVerb}): ${commitTitle}`,
				tree: newTree.sha,
				parents: [headCommitSha],
			},
		},
	);
	if (!newCommitResp.ok) {
		const detail = await newCommitResp.text();
		throw new Error(
			`创建 Git Commit 失败 (${newCommitResp.status}): ${detail}`,
		);
	}
	const newCommit = await newCommitResp.json();

	const updateRefResp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/git/refs/heads/${encodeURIComponent(config.branch)}`,
		{
			method: "PATCH",
			body: {
				sha: newCommit.sha,
				force: false,
			},
		},
	);
	if (!updateRefResp.ok) {
		const detail = await updateRefResp.text();
		throw new Error(
			`推送到分支 ${config.branch} 失败 (${updateRefResp.status}): ${detail}`,
		);
	}

	return {
		ok: true,
		slug,
		filename,
		path: targetPath,
		sha: computeGitBlobSha(markdownContent),
		commitSha: newCommit.sha,
		postUrl: `/posts/${slug}/`,
	};
}

async function handleDeletePost(config, payload) {
	const { path: rawPath, sha } = payload || {};
	const { repoPath, filename } = sanitizePostPath(rawPath);

	const targetSha = sha || (await getExistingFileSha(config, repoPath));
	if (!targetSha) {
		const err = new Error("该文章不存在或已被删除");
		err.statusCode = 404;
		throw err;
	}

	const resp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/contents/${encodeRepoPath(repoPath)}`,
		{
			method: "DELETE",
			body: {
				message: `post(delete): ${filename}`,
				sha: targetSha,
				branch: config.branch,
			},
		},
	);

	if (!resp.ok) {
		const detail = await resp.text();
		throw new Error(`删除文章失败 (${resp.status}): ${detail}`);
	}

	return { ok: true, deletedPath: repoPath };
}

function resolveSafeAssetRepoPath(rawAssetPath, postDir = POSTS_DIR) {
	const cleaned = String(rawAssetPath || "")
		.trim()
		.replace(/\\/g, "/");
	if (!cleaned) return null;

	let candidate;
	if (
		cleaned.startsWith("src/content/posts/") ||
		cleaned.startsWith("public/")
	) {
		candidate = cleaned;
	} else if (cleaned.startsWith("/")) {
		candidate = `public${cleaned}`;
	} else {
		const normalizedRel = cleaned.replace(/^\.\//, "");
		candidate = `${postDir}/${normalizedRel}`;
	}

	const parts = [];
	for (const seg of candidate.split("/")) {
		if (!seg || seg === ".") continue;
		if (seg === "..") parts.pop();
		else parts.push(seg);
	}
	const resolved = parts.join("/");
	if (
		!resolved.startsWith("src/content/posts/") &&
		!resolved.startsWith("public/")
	) {
		return null;
	}
	return resolved;
}

async function handleServeAsset(res, config, query) {
	const repoPath = resolveSafeAssetRepoPath(
		query.get("path"),
		query.get("base") || POSTS_DIR,
	);
	if (!repoPath) {
		sendJson(res, 400, { error: "非法资源路径" });
		return;
	}

	const extMatch = /(\.[A-Za-z0-9]+)$/.exec(repoPath.toLowerCase());
	const mime =
		(extMatch && MIME_BY_EXT[extMatch[1]]) || "application/octet-stream";

	const resp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/contents/${encodeRepoPath(repoPath)}?ref=${encodeURIComponent(config.branch)}`,
		{ accept: "application/vnd.github.raw+json" },
	);

	if (!resp.ok) {
		sendJson(res, resp.status === 404 ? 404 : 502, {
			error: "读取图片资源失败",
		});
		return;
	}

	const arrayBuf = await resp.arrayBuffer();
	res.statusCode = 200;
	res.setHeader("Content-Type", mime);
	res.setHeader("Cache-Control", "private, max-age=3600");
	res.setHeader("X-Content-Type-Options", "nosniff");
	if (mime === "image/svg+xml") {
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; style-src 'unsafe-inline'",
		);
	}
	res.end(Buffer.from(arrayBuf));
}

async function handleServeBlob(res, config, query) {
	const sha = String(query.get("sha") || "").trim();
	const requestedMime = String(query.get("mime") || "").trim();
	if (!/^[0-9a-f]{40}$/i.test(sha)) {
		sendJson(res, 400, { error: "无效的 Blob SHA" });
		return;
	}

	const mime = EXT_BY_MIME[requestedMime] ? requestedMime : "image/webp";
	const resp = await githubFetch(
		config,
		`/repos/${config.owner}/${config.repo}/git/blobs/${sha}`,
	);
	if (!resp.ok) {
		sendJson(res, resp.status === 404 ? 404 : 502, {
			error: "读取暂存图片失败",
		});
		return;
	}

	const data = await resp.json();
	const buf = Buffer.from(data.content || "", "base64");
	res.statusCode = 200;
	res.setHeader("Content-Type", mime);
	res.setHeader("Cache-Control", "private, max-age=86400");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.end(buf);
}

export default async function handler(req, res) {
	const config = getConfig();
	const reqUrl = new URL(req.url || "/api/cms", "http://localhost");
	const method = (req.method || "GET").toUpperCase();

	try {
		if (method === "GET") {
			const action = reqUrl.searchParams.get("action") || "status";
			if (action === "status") {
				sendJson(res, 200, {
					configured: config.configured,
					missingEnv: config.missingEnv,
					authenticated: isAuthenticated(req, config),
					repo: config.githubRepo,
					branch: config.branch,
				});
				return;
			}

			if (!isAuthenticated(req, config)) {
				sendJson(res, 401, { error: "未登录或登录已过期" });
				return;
			}

			if (action === "asset") {
				await handleServeAsset(res, config, reqUrl.searchParams);
				return;
			}
			if (action === "blob") {
				await handleServeBlob(res, config, reqUrl.searchParams);
				return;
			}

			sendJson(res, 400, { error: "未知的 GET 操作" });
			return;
		}

		if (method !== "POST") {
			sendJson(res, 405, { error: "Method Not Allowed" });
			return;
		}

		if (!verifySameOrigin(req)) {
			sendJson(res, 403, { error: "跨站请求被拒绝" });
			return;
		}

		const body = await readJsonBody(req);
		const action = String(body.action || "").trim();

		if (action === "status") {
			sendJson(res, 200, {
				configured: config.configured,
				missingEnv: config.missingEnv,
				authenticated: isAuthenticated(req, config),
				repo: config.githubRepo,
				branch: config.branch,
			});
			return;
		}

		if (action === "logout") {
			res.setHeader("Set-Cookie", buildSessionCookie(req, "", 0));
			sendJson(res, 200, { ok: true });
			return;
		}

		if (!config.configured) {
			sendJson(res, 503, {
				error: `服务端尚未配置环境变量: ${config.missingEnv.join(", ")}。请在 Netlify / Vercel 项目设置中添加后重新触发部署。`,
				missingEnv: config.missingEnv,
			});
			return;
		}

		if (action === "login") {
			const password = String(body.password || "");
			if (!password || !safeEqualStrings(password, config.adminPassword)) {
				await new Promise((resolve) => setTimeout(resolve, 350));
				sendJson(res, 401, { error: "密码错误，请重试" });
				return;
			}

			// Verify GitHub token has access to target repo right at login time
			const repoResp = await githubFetch(
				config,
				`/repos/${config.owner}/${config.repo}`,
			);
			if (!repoResp.ok) {
				sendJson(res, 502, {
					error: `密码正确，但 GITHUB_TOKEN 无法访问仓库 ${config.githubRepo} (HTTP ${repoResp.status})。请检查环境变量中的 GITHUB_TOKEN 权限。`,
				});
				return;
			}

			const { token, expiresAt } = createSessionToken(config.sessionSecret);
			res.setHeader(
				"Set-Cookie",
				buildSessionCookie(req, token, SESSION_TTL_SECONDS),
			);
			sendJson(res, 200, {
				ok: true,
				repo: config.githubRepo,
				branch: config.branch,
				expiresAt,
			});
			return;
		}

		if (!isAuthenticated(req, config)) {
			sendJson(res, 401, { error: "登录已过期，请重新输入密码" });
			return;
		}

		if (action === "listPosts") {
			const result = await handleListPosts(config);
			sendJson(res, 200, result);
			return;
		}

		if (action === "getPost") {
			const result = await handleGetPost(config, body.path);
			sendJson(res, 200, result);
			return;
		}

		if (action === "uploadImage") {
			const result = await handleUploadImage(config, body);
			sendJson(res, 200, result);
			return;
		}

		if (action === "savePost") {
			const result = await handleSavePost(config, body);
			sendJson(res, 200, result);
			return;
		}

		if (action === "deletePost") {
			const result = await handleDeletePost(config, body);
			sendJson(res, 200, result);
			return;
		}

		sendJson(res, 400, { error: `不支持的操作: ${action}` });
	} catch (err) {
		const statusCode = Number(err?.statusCode) || 500;
		sendJson(res, statusCode, {
			error: err?.message || "服务器内部错误",
			code: err?.code,
		});
	}
}
