const DRAFT_STORAGE_KEY = "fuwari_admin_autosave_v1";
const THEME_STORAGE_KEY = "fuwari_admin_theme";

const state = {
	posts: [],
	categories: [],
	tags: [],
	filter: "all",
	search: "",
	splitPreview: false,
	propsOpen: true,
	mobileScreen: "list",
	mobileTab: "write",
	isDirty: false,
	isSaving: false,
	current: {
		isNew: true,
		originalPath: "",
		sha: "",
		slug: "",
		title: "",
		published: getLocalToday(),
		updated: "",
		category: "",
		tags: [],
		description: "",
		image: "",
		lang: "zh-CN",
		draft: false,
		body: "",
	},
	pendingBlobs: [],
	previewUrlMap: new Map(),
};

const els = {
	authScreen: document.getElementById("auth-screen"),
	envAlert: document.getElementById("env-alert"),
	envAlertDetail: document.getElementById("env-alert-detail"),
	authError: document.getElementById("auth-error"),
	loginForm: document.getElementById("login-form"),
	loginPassword: document.getElementById("login-password"),
	loginSubmitBtn: document.getElementById("login-submit-btn"),
	togglePasswordBtn: document.getElementById("toggle-password-visibility"),
	authThemeBtn: document.getElementById("auth-theme-btn"),

	studioShell: document.getElementById("studio-shell"),
	refreshPostsBtn: document.getElementById("refresh-posts-btn"),
	themeToggleBtn: document.getElementById("theme-toggle-btn"),
	logoutBtn: document.getElementById("logout-btn"),
	postSearchInput: document.getElementById("post-search-input"),
	newPostBtn: document.getElementById("new-post-btn"),
	countAll: document.getElementById("count-all"),
	countPublished: document.getElementById("count-published"),
	countDraft: document.getElementById("count-draft"),
	postsList: document.getElementById("posts-list"),

	draftBanner: document.getElementById("draft-restore-banner"),
	draftBannerLabel: document.getElementById("draft-restore-label"),
	restoreDraftBtn: document.getElementById("restore-draft-btn"),
	discardDraftBtn: document.getElementById("discard-draft-btn"),

	mobileBackBtn: document.getElementById("mobile-back-btn"),
	desktopSidebarToggle: document.getElementById("desktop-sidebar-toggle"),
	slugIndicator: document.getElementById("slug-indicator"),
	saveStatus: document.getElementById("save-status"),
	viewLivePostLink: document.getElementById("view-live-post-link"),
	toggleSplitPreviewBtn: document.getElementById("toggle-split-preview-btn"),
	togglePropsPanelBtn: document.getElementById("toggle-props-panel-btn"),
	saveDraftBtn: document.getElementById("save-draft-btn"),
	publishPostBtn: document.getElementById("publish-post-btn"),

	uploadInlineImageBtn: document.getElementById("upload-inline-image-btn"),
	inlineImageFileInput: document.getElementById("inline-image-file-input"),
	smartCompressCheckbox: document.getElementById("smart-compress-checkbox"),
	wordCountIndicator: document.getElementById("word-count-indicator"),

	editorPane: document.getElementById("editor-pane"),
	titleInput: document.getElementById("post-title-input"),
	bodyTextarea: document.getElementById("post-body-textarea"),

	previewPane: document.getElementById("preview-pane"),
	previewTitle: document.getElementById("preview-title"),
	previewMeta: document.getElementById("preview-meta"),
	previewCoverImg: document.getElementById("preview-cover-img"),
	previewBody: document.getElementById("preview-body"),

	propsPanel: document.getElementById("props-panel"),
	slugInput: document.getElementById("post-slug-input"),
	autoSlugBtn: document.getElementById("auto-slug-btn"),
	slugUrlPreview: document.getElementById("slug-url-preview"),
	publishedInput: document.getElementById("post-published-input"),
	updatedInput: document.getElementById("post-updated-input"),
	setUpdatedTodayBtn: document.getElementById("set-updated-today-btn"),
	categoryInput: document.getElementById("post-category-input"),
	categorySuggestions: document.getElementById("category-suggestions"),
	selectedTagsList: document.getElementById("selected-tags-list"),
	tagNewInput: document.getElementById("tag-new-input"),
	addTagBtn: document.getElementById("add-tag-btn"),
	tagSuggestions: document.getElementById("tag-suggestions"),
	descriptionInput: document.getElementById("post-description-input"),
	extractDescBtn: document.getElementById("extract-desc-btn"),
	imageInput: document.getElementById("post-image-input"),
	coverPreviewImg: document.getElementById("cover-preview-img"),
	uploadCoverBtn: document.getElementById("upload-cover-btn"),
	coverFileInput: document.getElementById("cover-file-input"),
	clearCoverBtn: document.getElementById("clear-cover-btn"),
	langSelect: document.getElementById("post-lang-select"),
	dangerZone: document.getElementById("danger-zone"),
	deletePostBtn: document.getElementById("delete-post-btn"),

	toastStack: document.getElementById("toast-stack"),
};

function getLocalToday() {
	const now = new Date();
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, "0");
	const d = String(now.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

function escapeHtml(raw) {
	return String(raw ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function showToast(message, type = "info", action = null) {
	const item = document.createElement("div");
	item.className = `toast ${type === "success" ? "toast-success" : type === "error" ? "toast-error" : ""}`;

	const textSpan = document.createElement("span");
	textSpan.textContent = message;
	item.appendChild(textSpan);

	if (action && typeof action.onClick === "function") {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "toast-action";
		btn.textContent = action.label;
		btn.addEventListener("click", () => {
			action.onClick();
			item.remove();
		});
		item.appendChild(btn);
	}

	els.toastStack.appendChild(item);
	setTimeout(
		() => {
			item.remove();
		},
		action ? 6500 : 3800,
	);
}

async function apiCall(payload) {
	const resp = await fetch("/api/cms", {
		method: "POST",
		credentials: "same-origin",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify(payload),
	});

	let data = {};
	try {
		data = await resp.json();
	} catch {
		data = {};
	}

	if (resp.status === 401 && payload.action !== "login") {
		showAuthScreen("登录已过期，请重新输入管理密码");
		const err = new Error(data.error || "登录已过期");
		err.status = 401;
		throw err;
	}

	if (!resp.ok) {
		const err = new Error(data.error || `请求失败 (HTTP ${resp.status})`);
		err.status = resp.status;
		err.code = data.code;
		throw err;
	}

	return data;
}

function toggleTheme() {
	const isDark = document.documentElement.getAttribute("data-theme") === "dark";
	if (isDark) {
		document.documentElement.removeAttribute("data-theme");
		localStorage.setItem(THEME_STORAGE_KEY, "light");
	} else {
		document.documentElement.setAttribute("data-theme", "dark");
		localStorage.setItem(THEME_STORAGE_KEY, "dark");
	}
}

function showAuthScreen(errorMessage = "") {
	els.studioShell.hidden = true;
	els.authScreen.hidden = false;
	if (errorMessage) {
		els.authError.textContent = errorMessage;
		els.authError.hidden = false;
	} else {
		els.authError.hidden = true;
	}
	setTimeout(() => els.loginPassword.focus(), 50);
}

function showStudioScreen() {
	els.authScreen.hidden = true;
	els.studioShell.hidden = false;
}

function setMobileScreen(screenName) {
	state.mobileScreen = screenName;
	els.studioShell.setAttribute("data-mobile-screen", screenName);
}

function setMobileTab(tabName) {
	state.mobileTab = tabName;
	els.studioShell.setAttribute("data-mobile-tab", tabName);
	for (const btn of document.querySelectorAll("[data-mobile-tab-btn]")) {
		btn.classList.toggle(
			"is-active",
			btn.getAttribute("data-mobile-tab-btn") === tabName,
		);
	}
	if (tabName === "preview") {
		renderLivePreview();
	}
}

function setSaveStatus(text, variant = "") {
	els.saveStatus.textContent = text;
	els.saveStatus.className = `save-status ${variant ? `is-${variant}` : ""}`;
}

/* ==================== Local Draft Autosave ==================== */
let autosaveTimer = null;

function scheduleLocalAutosave() {
	state.isDirty = true;
	setSaveStatus("未发布修改 · 本地暂存中…", "dirty");
	if (autosaveTimer) clearTimeout(autosaveTimer);
	autosaveTimer = setTimeout(() => {
		saveDraftToLocal();
	}, 320);
}

function saveDraftToLocal() {
	try {
		syncFormToState();
		const hasContent =
			state.current.title.trim() ||
			state.current.body.trim() ||
			state.pendingBlobs.length > 0;
		if (!hasContent) return;

		const snapshot = {
			current: state.current,
			pendingBlobs: state.pendingBlobs.map((b) => ({
				filename: b.filename,
				repoPath: b.repoPath,
				relativePath: b.relativePath,
				blobSha: b.blobSha,
				mimeType: b.mimeType,
				previewUrl: b.previewUrl,
			})),
			savedAt: Date.now(),
		};
		localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(snapshot));
		setSaveStatus("已自动暂存到本机", "dirty");
	} catch {
		// Ignore storage quota errors
	}
}

function clearLocalDraft() {
	localStorage.removeItem(DRAFT_STORAGE_KEY);
	els.draftBanner.hidden = true;
}

function checkLocalDraftBanner() {
	try {
		const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
		if (!raw) {
			els.draftBanner.hidden = true;
			return;
		}
		const snapshot = JSON.parse(raw);
		if (!snapshot?.current) {
			els.draftBanner.hidden = true;
			return;
		}
		const labelTitle = snapshot.current.title?.trim() || "未命名草稿";
		els.draftBannerLabel.textContent = `未提交草稿：《${labelTitle.slice(0, 14)}》`;
		els.draftBanner.hidden = false;
	} catch {
		els.draftBanner.hidden = true;
	}
}

function restoreLocalDraft() {
	try {
		const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
		if (!raw) return;
		const snapshot = JSON.parse(raw);
		if (!snapshot?.current) return;

		state.current = {
			...state.current,
			...snapshot.current,
			tags: Array.isArray(snapshot.current.tags) ? snapshot.current.tags : [],
		};
		state.pendingBlobs = Array.isArray(snapshot.pendingBlobs)
			? snapshot.pendingBlobs
			: [];
		for (const blob of state.pendingBlobs) {
			if (blob.relativePath && blob.previewUrl) {
				state.previewUrlMap.set(blob.relativePath, blob.previewUrl);
				state.previewUrlMap.set(
					blob.relativePath.replace(/^\.\//, ""),
					blob.previewUrl,
				);
			}
		}

		populateFormFromState();
		state.isDirty = true;
		els.draftBanner.hidden = true;
		setSaveStatus("已恢复本机暂存草稿", "dirty");
		setMobileScreen("editor");
		setMobileTab("write");
		showToast("已恢复上次未提交的草稿", "success");
	} catch {
		showToast("恢复本地草稿失败", "error");
	}
}

/* ==================== Slug & Word Count Helpers ==================== */
function generateAutoSlug(title, dateStr) {
	const ascii = String(title || "")
		.toLowerCase()
		.replace(/['"`]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "");

	const baseDate = (dateStr || getLocalToday()).replace(/[^0-9-]/g, "");
	if (ascii && ascii.length >= 3) {
		return ascii.slice(0, 48);
	}
	const rand = Math.random().toString(36).slice(2, 6);
	return ascii ? `${baseDate}-${ascii}` : `post-${baseDate}-${rand}`;
}

function countWords(text) {
	const plain = String(text || "")
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[[^\]]*]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
		.replace(/<[^>]+>/g, " ");
	const cjk = plain.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g);
	const latin = plain
		.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ")
		.match(/[A-Za-z0-9_]+/g);
	return (cjk ? cjk.length : 0) + (latin ? latin.length : 0);
}

function updateSlugIndicators() {
	const rawSlug = els.slugInput.value.trim().replace(/\.(md|mdx)$/i, "");
	const displaySlug = rawSlug || "自动生成";
	els.slugUrlPreview.textContent = `/posts/${displaySlug}/`;
	els.slugIndicator.textContent = state.current.isNew
		? rawSlug
			? `${rawSlug}.md (新建)`
			: "新文章"
		: `${rawSlug || state.current.slug}.md`;

	if (!state.current.isNew && state.current.slug && !state.current.draft) {
		els.viewLivePostLink.href = `/posts/${state.current.slug}/`;
		els.viewLivePostLink.hidden = false;
	} else {
		els.viewLivePostLink.hidden = true;
	}
}

function updateWordCountUI() {
	const count = countWords(els.bodyTextarea.value);
	const mins = Math.max(1, Math.round(count / 350));
	els.wordCountIndicator.textContent = `${count} 字 · 约 ${mins} 分钟`;
}

/* ==================== Form <-> State Sync ==================== */
function syncFormToState() {
	state.current.title = els.titleInput.value;
	state.current.body = els.bodyTextarea.value;
	state.current.slug = els.slugInput.value.trim().replace(/\.(md|mdx)$/i, "");
	state.current.published = els.publishedInput.value || getLocalToday();
	state.current.updated = els.updatedInput.value || "";
	state.current.category = els.categoryInput.value.trim();
	state.current.description = els.descriptionInput.value.trim();
	state.current.image = els.imageInput.value.trim();
	state.current.lang = els.langSelect.value;
}

function populateFormFromState() {
	els.titleInput.value = state.current.title || "";
	els.bodyTextarea.value = state.current.body || "";
	els.slugInput.value = state.current.slug || "";
	els.publishedInput.value = state.current.published || getLocalToday();
	els.updatedInput.value = state.current.updated || "";
	els.categoryInput.value = state.current.category || "";
	els.descriptionInput.value = state.current.description || "";
	els.imageInput.value = state.current.image || "";

	const langVal = state.current.lang || "";
	if ([...els.langSelect.options].some((opt) => opt.value === langVal)) {
		els.langSelect.value = langVal;
	} else {
		els.langSelect.value = "";
	}

	els.dangerZone.hidden = state.current.isNew;
	els.publishPostBtn.textContent = state.current.isNew
		? "发布"
		: state.current.draft
			? "正式发布"
			: "发布更新";

	renderSelectedTags();
	renderTaxonomySuggestions();
	updateCoverPreview();
	updateSlugIndicators();
	updateWordCountUI();
	renderPostsList();
	if (state.splitPreview || state.mobileTab === "preview") {
		renderLivePreview();
	}
}

/* ==================== Tags & Category Chips ==================== */
function renderSelectedTags() {
	els.selectedTagsList.innerHTML = "";
	for (const tag of state.current.tags) {
		const chip = document.createElement("span");
		chip.className = "tag-chip";
		chip.textContent = tag;

		const removeBtn = document.createElement("button");
		removeBtn.type = "button";
		removeBtn.setAttribute("aria-label", `移除标签 ${tag}`);
		removeBtn.textContent = "×";
		removeBtn.addEventListener("click", () => {
			state.current.tags = state.current.tags.filter((t) => t !== tag);
			renderSelectedTags();
			renderTaxonomySuggestions();
			scheduleLocalAutosave();
			if (state.splitPreview) renderLivePreview();
		});

		chip.appendChild(removeBtn);
		els.selectedTagsList.appendChild(chip);
	}
}

function addTag(rawTag) {
	const parts = String(rawTag || "")
		.split(/[,，]/)
		.map((t) => t.trim())
		.filter(Boolean);
	if (parts.length === 0) return;

	let changed = false;
	for (const tag of parts) {
		if (!state.current.tags.includes(tag)) {
			state.current.tags.push(tag);
			changed = true;
		}
	}
	if (changed) {
		renderSelectedTags();
		renderTaxonomySuggestions();
		scheduleLocalAutosave();
		if (state.splitPreview) renderLivePreview();
	}
}

function renderTaxonomySuggestions() {
	els.categorySuggestions.innerHTML = "";
	const currentCat = els.categoryInput.value.trim();
	for (const cat of state.categories.slice(0, 12)) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = `suggestion-chip ${currentCat === cat ? "is-selected" : ""}`;
		btn.textContent = cat;
		btn.addEventListener("click", () => {
			els.categoryInput.value = cat;
			state.current.category = cat;
			renderTaxonomySuggestions();
			scheduleLocalAutosave();
			if (state.splitPreview) renderLivePreview();
		});
		els.categorySuggestions.appendChild(btn);
	}

	els.tagSuggestions.innerHTML = "";
	for (const tag of state.tags.slice(0, 18)) {
		const selected = state.current.tags.includes(tag);
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = `suggestion-chip ${selected ? "is-selected" : ""}`;
		btn.textContent = selected ? `✓ ${tag}` : `+ ${tag}`;
		btn.addEventListener("click", () => {
			if (state.current.tags.includes(tag)) {
				state.current.tags = state.current.tags.filter((t) => t !== tag);
			} else {
				state.current.tags.push(tag);
			}
			renderSelectedTags();
			renderTaxonomySuggestions();
			scheduleLocalAutosave();
			if (state.splitPreview) renderLivePreview();
		});
		els.tagSuggestions.appendChild(btn);
	}
}

/* ==================== Image Resolution & Smart Compression ==================== */
function resolvePreviewImageUrl(rawSrc) {
	const src = String(rawSrc || "").trim();
	if (!src) return "";
	if (
		src.startsWith("http://") ||
		src.startsWith("https://") ||
		src.startsWith("data:") ||
		src.startsWith("blob:")
	) {
		return src;
	}

	if (state.previewUrlMap.has(src)) {
		return state.previewUrlMap.get(src);
	}
	const stripped = src.replace(/^\.\//, "");
	if (state.previewUrlMap.has(stripped)) {
		return state.previewUrlMap.get(stripped);
	}

	let baseDir = "src/content/posts";
	if (state.current.originalPath?.includes("/")) {
		const lastSlash = state.current.originalPath.lastIndexOf("/");
		baseDir = state.current.originalPath.slice(0, lastSlash);
	}
	return `/api/cms?action=asset&path=${encodeURIComponent(src)}&base=${encodeURIComponent(baseDir)}`;
}

function updateCoverPreview() {
	const raw = els.imageInput.value.trim();
	if (!raw) {
		els.coverPreviewImg.hidden = true;
		els.coverPreviewImg.removeAttribute("src");
		els.clearCoverBtn.hidden = true;
		return;
	}
	els.coverPreviewImg.src = resolvePreviewImageUrl(raw);
	els.coverPreviewImg.hidden = false;
	els.clearCoverBtn.hidden = false;
}

function loadImageElement(file) {
	return new Promise((resolve, reject) => {
		const objectUrl = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => {
			URL.revokeObjectURL(objectUrl);
			resolve(img);
		};
		img.onerror = () => {
			URL.revokeObjectURL(objectUrl);
			reject(new Error("无法解析该图片格式"));
		};
		img.src = objectUrl;
	});
}

function canvasToBlob(canvas, mimeType, quality) {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), mimeType, quality);
	});
}

async function prepareImageForUpload(file) {
	const isGifOrSvg =
		file.type === "image/gif" ||
		file.type === "image/svg+xml" ||
		/\.(gif|svg)$/i.test(file.name);
	const mustCompress = file.size > 3.7 * 1024 * 1024;
	const wantCompress = els.smartCompressCheckbox.checked || mustCompress;

	if (isGifOrSvg || (!wantCompress && file.size <= 3.7 * 1024 * 1024)) {
		return {
			blob: file,
			mimeType: file.type || "image/png",
			filename: file.name,
		};
	}

	try {
		const img = await loadImageElement(file);
		const maxSide = 1920;
		let width = img.naturalWidth || img.width;
		let height = img.naturalHeight || img.height;

		if (width > maxSide || height > maxSide) {
			const ratio = Math.min(maxSide / width, maxSide / height);
			width = Math.round(width * ratio);
			height = Math.round(height * ratio);
		}

		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		ctx.drawImage(img, 0, 0, width, height);

		let outBlob = await canvasToBlob(canvas, "image/webp", 0.86);
		let outMime = "image/webp";

		if (!outBlob || outBlob.type !== "image/webp") {
			outBlob = await canvasToBlob(canvas, "image/jpeg", 0.86);
			outMime = "image/jpeg";
		}

		if (outBlob && (outBlob.size < file.size || mustCompress)) {
			return {
				blob: outBlob,
				mimeType: outMime,
				filename: file.name,
			};
		}
	} catch {
		// Fall back to original file if browser couldn't decode via canvas
	}

	return {
		blob: file,
		mimeType: file.type || "image/jpeg",
		filename: file.name,
	};
}

function blobToBase64(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const result = String(reader.result || "");
			const idx = result.indexOf(",");
			resolve(idx !== -1 ? result.slice(idx + 1) : result);
		};
		reader.onerror = () => reject(new Error("读取图片文件失败"));
		reader.readAsDataURL(blob);
	});
}

async function uploadSingleImageFile(file) {
	const prepared = await prepareImageForUpload(file);
	if (prepared.blob.size > 4 * 1024 * 1024) {
		throw new Error(`图片 "${file.name}" 超过 4MB，请开启智能压缩后重试`);
	}

	const contentBase64 = await blobToBase64(prepared.blob);
	const result = await apiCall({
		action: "uploadImage",
		filename: prepared.filename,
		contentBase64,
		mimeType: prepared.mimeType,
	});

	const localPreviewUrl = URL.createObjectURL(prepared.blob);
	state.pendingBlobs.push({
		filename: result.filename,
		repoPath: result.repoPath,
		relativePath: result.relativePath,
		blobSha: result.blobSha,
		mimeType: result.mimeType,
		previewUrl: result.previewUrl,
	});

	state.previewUrlMap.set(result.relativePath, localPreviewUrl);
	state.previewUrlMap.set(
		result.relativePath.replace(/^\.\//, ""),
		localPreviewUrl,
	);
	return result;
}

function insertAtCursor(
	textarea,
	snippet,
	selectStartOffset = 0,
	selectEndOffset = 0,
) {
	textarea.focus();
	const start = textarea.selectionStart ?? textarea.value.length;
	const end = textarea.selectionEnd ?? textarea.value.length;
	const before = textarea.value.slice(0, start);
	const after = textarea.value.slice(end);

	textarea.value = `${before}${snippet}${after}`;
	const newStart = start + (selectStartOffset || snippet.length);
	const newEnd = start + (selectEndOffset || snippet.length);
	textarea.setSelectionRange(newStart, newEnd);
}

async function handleInlineImagesUpload(fileList) {
	const files = [...fileList].filter(
		(f) =>
			f.type.startsWith("image/") ||
			/\.(png|jpe?g|webp|gif|avif|heic)$/i.test(f.name),
	);
	if (files.length === 0) return;

	els.uploadInlineImageBtn.disabled = true;
	let lastUploadedPath = "";

	try {
		for (let i = 0; i < files.length; i += 1) {
			setSaveStatus(`正在上传图片 (${i + 1}/${files.length})…`, "dirty");
			const uploaded = await uploadSingleImageFile(files[i]);
			lastUploadedPath = uploaded.relativePath;

			const needsLeadingNewline =
				els.bodyTextarea.value.length > 0 &&
				!els.bodyTextarea.value
					.slice(0, els.bodyTextarea.selectionStart)
					.endsWith("\n");
			const prefix = needsLeadingNewline ? "\n\n" : "";
			const mdImg = `${prefix}![](${uploaded.relativePath})\n`;
			insertAtCursor(els.bodyTextarea, mdImg);
		}

		scheduleLocalAutosave();
		updateWordCountUI();
		if (state.splitPreview || state.mobileTab === "preview") {
			renderLivePreview();
		}

		const hasCover = Boolean(els.imageInput.value.trim());
		showToast(
			files.length > 1 ? `已插入 ${files.length} 张图片` : "图片已插入正文",
			"success",
			!hasCover && lastUploadedPath
				? {
						label: "设为封面",
						onClick: () => {
							els.imageInput.value = lastUploadedPath;
							state.current.image = lastUploadedPath;
							updateCoverPreview();
							scheduleLocalAutosave();
							showToast("已设为文章封面", "success");
						},
					}
				: null,
		);
	} catch (err) {
		showToast(err.message || "图片上传失败", "error");
	} finally {
		els.uploadInlineImageBtn.disabled = false;
		els.inlineImageFileInput.value = "";
	}
}

async function handleCoverImageUpload(file) {
	if (!file) return;
	els.uploadCoverBtn.disabled = true;
	els.uploadCoverBtn.textContent = "上传中…";
	try {
		const uploaded = await uploadSingleImageFile(file);
		els.imageInput.value = uploaded.relativePath;
		state.current.image = uploaded.relativePath;
		updateCoverPreview();
		scheduleLocalAutosave();
		if (state.splitPreview || state.mobileTab === "preview") {
			renderLivePreview();
		}
		showToast("封面图已上传", "success");
	} catch (err) {
		showToast(err.message || "封面上传失败", "error");
	} finally {
		els.uploadCoverBtn.disabled = false;
		els.uploadCoverBtn.textContent = "相册/本地上传封面";
		els.coverFileInput.value = "";
	}
}

/* ==================== Markdown Formatting Shortcuts ==================== */
function applyMarkdownFormat(action) {
	const ta = els.bodyTextarea;
	const start = ta.selectionStart ?? 0;
	const end = ta.selectionEnd ?? 0;
	const selected = ta.value.slice(start, end);

	const wrapSelection = (before, after, placeholder) => {
		const inner = selected || placeholder;
		const full = `${before}${inner}${after}`;
		insertAtCursor(ta, full, before.length, before.length + inner.length);
	};

	const prefixLine = (prefix, placeholder) => {
		const needsNl = start > 0 && ta.value[start - 1] !== "\n" ? "\n" : "";
		const text = selected || placeholder;
		const full = `${needsNl}${prefix}${text}`;
		insertAtCursor(ta, full, needsNl.length + prefix.length, full.length);
	};

	switch (action) {
		case "h1":
			prefixLine("# ", "一级标题");
			break;
		case "h2":
			prefixLine("## ", "二级标题");
			break;
		case "h3":
			prefixLine("### ", "三级标题");
			break;
		case "bold":
			wrapSelection("**", "**", "加粗文字");
			break;
		case "italic":
			wrapSelection("*", "*", "斜体文字");
			break;
		case "code":
			wrapSelection("`", "`", "code");
			break;
		case "codeblock": {
			const needsNl = start > 0 && ta.value[start - 1] !== "\n" ? "\n" : "";
			const inner = selected || "// 在此输入代码";
			const prefix = `${needsNl}\`\`\`bash\n`;
			const suffix = "\n```\n";
			insertAtCursor(
				ta,
				`${prefix}${inner}${suffix}`,
				prefix.length,
				prefix.length + inner.length,
			);
			break;
		}
		case "link":
			if (selected) {
				const snippet = `[${selected}](https://)`;
				insertAtCursor(ta, snippet, selected.length + 3, snippet.length - 1);
			} else {
				const snippet = "[链接标题](https://)";
				insertAtCursor(ta, snippet, 1, 5);
			}
			break;
		case "quote":
			prefixLine("> ", "引用内容");
			break;
		case "list":
			prefixLine("- ", "列表项");
			break;
		case "tip": {
			const needsNl = start > 0 && ta.value[start - 1] !== "\n" ? "\n" : "";
			const inner = selected || "在这里输入提示说明…";
			const prefix = `${needsNl}> [!TIP]\n> `;
			insertAtCursor(
				ta,
				`${prefix}${inner}\n`,
				prefix.length,
				prefix.length + inner.length,
			);
			break;
		}
		default:
			break;
	}

	scheduleLocalAutosave();
	updateWordCountUI();
	if (state.splitPreview) renderLivePreview();
}

/* ==================== Safe Markdown Preview Renderer ==================== */
function sanitizeHref(rawUrl) {
	const trimmed = String(rawUrl || "").trim();
	if (
		trimmed.startsWith("http://") ||
		trimmed.startsWith("https://") ||
		trimmed.startsWith("mailto:") ||
		trimmed.startsWith("/") ||
		trimmed.startsWith("./") ||
		trimmed.startsWith("#")
	) {
		return escapeHtml(trimmed);
	}
	return "#";
}

function renderInlineMarkdown(rawLine) {
	const codeTokens = [];
	let escaped = escapeHtml(rawLine).replace(/`([^`]+)`/g, (_, code) => {
		const idx = codeTokens.length;
		codeTokens.push(`<code>${code}</code>`);
		return `%%FUWARICODE_${idx}%%`;
	});

	// Images ![alt](src)
	escaped = escaped.replace(
		/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
		(_, alt, rawSrc) => {
			const decodedSrc = rawSrc.replace(/&amp;/g, "&");
			const resolved = escapeHtml(resolvePreviewImageUrl(decodedSrc));
			return `<img src="${resolved}" alt="${alt}" loading="lazy" />`;
		},
	);

	// Links [label](url)
	escaped = escaped.replace(
		/\[([^\]]+)\]\(([^)\s]+)\)/g,
		(_, label, rawHref) => {
			const decodedHref = rawHref.replace(/&amp;/g, "&");
			return `<a href="${sanitizeHref(decodedHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
		},
	);

	// Bold, Italic, Strikethrough
	escaped = escaped
		.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replace(/~~([^~]+)~~/g, "<del>$1</del>")
		.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");

	return escaped.replace(
		/%%FUWARICODE_(\d+)%%/g,
		(_, idx) => codeTokens[Number(idx)] || "",
	);
}

function renderMarkdownToHtml(markdown) {
	const lines = String(markdown || "")
		.replace(/\r\n/g, "\n")
		.split("\n");
	const html = [];
	let i = 0;

	while (i < lines.length) {
		const line = lines[i];

		if (!line.trim()) {
			i += 1;
			continue;
		}

		// Fenced code block
		const fenceMatch = /^```([A-Za-z0-9_+-]*)\s*$/.exec(line.trim());
		if (fenceMatch) {
			const lang = fenceMatch[1];
			const codeLines = [];
			i += 1;
			while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
				codeLines.push(lines[i]);
				i += 1;
			}
			i += 1;
			const langBadge = lang
				? `<span class="code-lang">${escapeHtml(lang)}</span>`
				: "";
			html.push(
				`<pre>${langBadge}<code>${escapeHtml(codeLines.join("\n"))}</code></pre>`,
			);
			continue;
		}

		// Headings
		const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
		if (headingMatch) {
			const level = headingMatch[1].length;
			html.push(
				`<h${level}>${renderInlineMarkdown(headingMatch[2].trim())}</h${level}>`,
			);
			i += 1;
			continue;
		}

		// Horizontal rule
		if (/^(---|\*\*\*|___)\s*$/.test(line.trim())) {
			html.push("<hr />");
			i += 1;
			continue;
		}

		// Blockquote & GitHub Admonitions (> [!TIP], > [!CAUTION], etc.)
		if (line.trimStart().startsWith(">")) {
			const quoteLines = [];
			while (i < lines.length && lines[i].trimStart().startsWith(">")) {
				quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
				i += 1;
			}
			const alertMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(
				(quoteLines[0] || "").trim(),
			);
			if (alertMatch) {
				const kind = alertMatch[1].toLowerCase();
				const bodyHtml = quoteLines
					.slice(1)
					.filter((l) => l.trim() !== "")
					.map((l) => `<p>${renderInlineMarkdown(l)}</p>`)
					.join("");
				html.push(
					`<div class="admonition admonition-${kind}"><div class="admonition-title">${kind}</div>${bodyHtml}</div>`,
				);
			} else {
				const inner = quoteLines
					.filter((l) => l.trim() !== "")
					.map((l) => `<p>${renderInlineMarkdown(l)}</p>`)
					.join("");
				html.push(`<blockquote>${inner}</blockquote>`);
			}
			continue;
		}

		// GFM Table
		if (
			line.includes("|") &&
			i + 1 < lines.length &&
			/^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
		) {
			const parseRow = (rowStr) =>
				rowStr
					.trim()
					.replace(/^\|/, "")
					.replace(/\|$/, "")
					.split("|")
					.map((c) => renderInlineMarkdown(c.trim()));

			const headers = parseRow(line);
			i += 2;
			const rows = [];
			while (
				i < lines.length &&
				lines[i].includes("|") &&
				lines[i].trim() !== ""
			) {
				rows.push(parseRow(lines[i]));
				i += 1;
			}
			const thead = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead>`;
			const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>`;
			html.push(`<table>${thead}${tbody}</table>`);
			continue;
		}

		// Unordered list (including task list)
		if (/^\s*[-*+]\s+/.test(line)) {
			const items = [];
			while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
				const itemRaw = lines[i].replace(/^\s*[-*+]\s+/, "");
				const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(itemRaw);
				if (taskMatch) {
					const checked = taskMatch[1].toLowerCase() === "x" ? "checked" : "";
					items.push(
						`<li style="list-style:none;margin-left:-1.2em;"><input type="checkbox" disabled ${checked} /> ${renderInlineMarkdown(taskMatch[2])}</li>`,
					);
				} else {
					items.push(`<li>${renderInlineMarkdown(itemRaw)}</li>`);
				}
				i += 1;
			}
			html.push(`<ul>${items.join("")}</ul>`);
			continue;
		}

		// Ordered list
		if (/^\s*\d+\.\s+/.test(line)) {
			const items = [];
			while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
				items.push(
					`<li>${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`,
				);
				i += 1;
			}
			html.push(`<ol>${items.join("")}</ol>`);
			continue;
		}

		// Paragraph
		const paraLines = [];
		while (
			i < lines.length &&
			lines[i].trim() !== "" &&
			!/^(#{1,6}\s+|```|---|\*\*\*|___|\s*>\s?|\s*[-*+]\s+|\s*\d+\.\s+)/.test(
				lines[i],
			)
		) {
			paraLines.push(renderInlineMarkdown(lines[i]));
			i += 1;
		}
		html.push(`<p>${paraLines.join("<br />")}</p>`);
	}

	return html.join("\n");
}

function renderLivePreview() {
	syncFormToState();
	els.previewTitle.textContent = state.current.title.trim() || "未命名文章";

	const metaParts = [];
	if (state.current.published)
		metaParts.push(`📅 ${escapeHtml(state.current.published)}`);
	if (state.current.category)
		metaParts.push(`📁 ${escapeHtml(state.current.category)}`);
	if (state.current.tags.length > 0) {
		metaParts.push(`🏷️ ${state.current.tags.map(escapeHtml).join(" · ")}`);
	}
	if (state.current.draft) {
		metaParts.push('<span class="badge badge-draft">草稿</span>');
	}
	els.previewMeta.innerHTML = metaParts.join("<span>·</span>");

	if (state.current.image) {
		els.previewCoverImg.src = resolvePreviewImageUrl(state.current.image);
		els.previewCoverImg.hidden = false;
	} else {
		els.previewCoverImg.hidden = true;
	}

	els.previewBody.innerHTML =
		renderMarkdownToHtml(state.current.body) ||
		'<p style="color:var(--text-muted);">暂无正文内容…</p>';
}

/* ==================== Posts List & CRUD ==================== */
function renderPostsList() {
	const total = state.posts.length;
	const draftCount = state.posts.filter((p) => p.frontmatter.draft).length;
	const pubCount = total - draftCount;

	els.countAll.textContent = String(total);
	els.countPublished.textContent = String(pubCount);
	els.countDraft.textContent = String(draftCount);

	const q = state.search.trim().toLowerCase();
	const filtered = state.posts.filter((post) => {
		if (state.filter === "published" && post.frontmatter.draft) return false;
		if (state.filter === "draft" && !post.frontmatter.draft) return false;
		if (!q) return true;
		const hay = [
			post.frontmatter.title,
			post.slug,
			post.frontmatter.category,
			...(post.frontmatter.tags || []),
			post.excerpt,
		]
			.join(" ")
			.toLowerCase();
		return hay.includes(q);
	});

	if (filtered.length === 0) {
		els.postsList.innerHTML = `<div class="empty-state">${
			state.posts.length === 0
				? "仓库暂无文章，点击右上角「写文章」开始创作"
				: "没有找到匹配的文章"
		}</div>`;
		return;
	}

	els.postsList.innerHTML = "";
	for (const post of filtered) {
		const btn = document.createElement("button");
		btn.type = "button";
		const isActive =
			!state.current.isNew && state.current.originalPath === post.path;
		btn.className = `post-item ${isActive ? "is-active" : ""}`;

		const top = document.createElement("div");
		top.className = "post-item-top";

		const titleSpan = document.createElement("span");
		titleSpan.className = "post-item-title";
		titleSpan.textContent = post.frontmatter.title || post.slug;

		const badge = document.createElement("span");
		badge.className = `badge ${post.frontmatter.draft ? "badge-draft" : "badge-published"}`;
		badge.textContent = post.frontmatter.draft ? "草稿" : "已发布";

		top.append(titleSpan, badge);

		const meta = document.createElement("div");
		meta.className = "post-item-meta";
		const dateSpan = document.createElement("span");
		dateSpan.textContent = post.frontmatter.published || "无日期";
		meta.appendChild(dateSpan);

		if (post.frontmatter.category) {
			const catSpan = document.createElement("span");
			catSpan.className = "post-item-category";
			catSpan.textContent = post.frontmatter.category;
			meta.appendChild(catSpan);
		}

		const wordsSpan = document.createElement("span");
		wordsSpan.textContent = `${post.words || 0} 字`;
		meta.appendChild(wordsSpan);

		btn.append(top, meta);

		if (post.excerpt) {
			const excerptDiv = document.createElement("div");
			excerptDiv.className = "post-item-excerpt";
			excerptDiv.textContent = post.excerpt;
			btn.appendChild(excerptDiv);
		}

		btn.addEventListener("click", () => {
			openExistingPost(post.path);
		});

		els.postsList.appendChild(btn);
	}
}

async function loadPosts(silent = false) {
	if (!silent) {
		els.postsList.innerHTML =
			'<div class="empty-state">正在同步 GitHub 仓库文章…</div>';
	}
	try {
		const data = await apiCall({ action: "listPosts" });
		state.posts = Array.isArray(data.posts) ? data.posts : [];
		state.categories = Array.isArray(data.categories) ? data.categories : [];
		state.tags = Array.isArray(data.tags) ? data.tags : [];
		renderPostsList();
		renderTaxonomySuggestions();
	} catch (err) {
		if (err.status === 401) return;
		els.postsList.innerHTML = `<div class="empty-state">同步失败：${escapeHtml(err.message)}</div>`;
		showToast(err.message || "加载文章列表失败", "error");
	}
}

function confirmDiscardIfDirty() {
	if (!state.isDirty) return true;
	return window.confirm(
		"当前有尚未发布到 GitHub 的修改，确定切换并放弃未提交内容吗？",
	);
}

function startNewPost(skipConfirm = false) {
	if (!skipConfirm && !confirmDiscardIfDirty()) return;

	state.pendingBlobs = [];
	state.isDirty = false;
	state.current = {
		isNew: true,
		originalPath: "",
		sha: "",
		slug: "",
		title: "",
		published: getLocalToday(),
		updated: "",
		category: "",
		tags: [],
		description: "",
		image: "",
		lang: "zh-CN",
		draft: false,
		body: "",
	};

	populateFormFromState();
	setSaveStatus("新文章", "");
	setMobileScreen("editor");
	setMobileTab("write");
	setTimeout(() => els.titleInput.focus(), 60);
}

async function openExistingPost(repoPath) {
	if (
		!state.current.isNew &&
		state.current.originalPath === repoPath &&
		!state.isDirty
	) {
		setMobileScreen("editor");
		return;
	}
	if (!confirmDiscardIfDirty()) return;

	setSaveStatus("正在加载文章…", "");
	try {
		const post = await apiCall({ action: "getPost", path: repoPath });
		state.pendingBlobs = [];
		state.isDirty = false;
		state.current = {
			isNew: false,
			originalPath: post.path,
			sha: post.sha,
			slug: post.slug,
			title: post.frontmatter.title || post.slug,
			published: post.frontmatter.published || getLocalToday(),
			updated: post.frontmatter.updated || "",
			category: post.frontmatter.category || "",
			tags: Array.isArray(post.frontmatter.tags) ? post.frontmatter.tags : [],
			description: post.frontmatter.description || "",
			image: post.frontmatter.image || "",
			lang: post.frontmatter.lang || "",
			draft: Boolean(post.frontmatter.draft),
			body: post.body || "",
		};

		populateFormFromState();
		setSaveStatus("已与 GitHub 同步", "synced");
		setMobileScreen("editor");
		setMobileTab("write");
	} catch (err) {
		showToast(err.message || "读取文章失败", "error");
		setSaveStatus("读取失败", "dirty");
	}
}

async function savePostToGitHub({ asDraft, force = false }) {
	if (state.isSaving) return;
	syncFormToState();

	if (!state.current.title.trim()) {
		showToast("请先输入文章标题", "error");
		setMobileTab("write");
		els.titleInput.focus();
		return;
	}

	if (!state.current.slug) {
		state.current.slug = generateAutoSlug(
			state.current.title,
			state.current.published,
		);
		els.slugInput.value = state.current.slug;
		updateSlugIndicators();
	}

	state.isSaving = true;
	els.publishPostBtn.disabled = true;
	els.saveDraftBtn.disabled = true;
	setSaveStatus(
		asDraft ? "正在同步草稿到 GitHub…" : "正在提交并触发部署…",
		"dirty",
	);

	try {
		const result = await apiCall({
			action: "savePost",
			slug: state.current.slug,
			originalPath: state.current.isNew ? "" : state.current.originalPath,
			sha: state.current.sha,
			frontmatter: {
				title: state.current.title.trim(),
				published: state.current.published || getLocalToday(),
				updated: state.current.updated || "",
				description: state.current.description,
				image: state.current.image,
				tags: state.current.tags,
				category: state.current.category,
				draft: Boolean(asDraft),
				lang: state.current.lang,
			},
			body: state.current.body,
			pendingBlobs: state.pendingBlobs,
			force,
		});

		state.current.isNew = false;
		state.current.originalPath = result.path;
		state.current.sha = result.sha;
		state.current.slug = result.slug;
		state.current.draft = Boolean(asDraft);
		state.pendingBlobs = [];
		state.isDirty = false;

		clearLocalDraft();
		populateFormFromState();
		setSaveStatus(
			asDraft ? "草稿已保存到 GitHub" : "已推送到 GitHub · Vercel 自动上线中",
			"synced",
		);

		showToast(
			asDraft
				? "草稿已同步保存"
				: "发布成功！Vercel 正在自动构建，约 1 分钟上线",
			"success",
			!asDraft
				? {
						label: "查看链接",
						onClick: () => window.open(result.postUrl, "_blank", "noopener"),
					}
				: null,
		);

		loadPosts(true);
	} catch (err) {
		if (err.code === "SHA_CONFLICT") {
			const overwrite = window.confirm(
				"远端文章刚被其他设备修改过，是否用当前版本强制覆盖保存？",
			);
			if (overwrite) {
				state.isSaving = false;
				els.publishPostBtn.disabled = false;
				els.saveDraftBtn.disabled = false;
				await savePostToGitHub({ asDraft, force: true });
				return;
			}
		}
		setSaveStatus("提交失败，内容仍保存在本机", "dirty");
		showToast(err.message || "保存失败", "error");
	} finally {
		state.isSaving = false;
		els.publishPostBtn.disabled = false;
		els.saveDraftBtn.disabled = false;
	}
}

async function deleteCurrentPost() {
	if (state.current.isNew || !state.current.originalPath) return;
	const ok = window.confirm(
		`确定要从 GitHub 永久删除《${state.current.title || state.current.slug}》吗？`,
	);
	if (!ok) return;

	els.deletePostBtn.disabled = true;
	setSaveStatus("正在删除文章…", "dirty");

	try {
		await apiCall({
			action: "deletePost",
			path: state.current.originalPath,
			sha: state.current.sha,
		});
		showToast("文章已删除", "success");
		state.isDirty = false;
		await loadPosts(true);
		startNewPost(true);
		setMobileScreen("list");
	} catch (err) {
		showToast(err.message || "删除失败", "error");
	} finally {
		els.deletePostBtn.disabled = false;
	}
}

/* ==================== Event Listeners & Boot ==================== */
function bindEvents() {
	els.authThemeBtn.addEventListener("click", toggleTheme);
	els.themeToggleBtn.addEventListener("click", toggleTheme);

	els.togglePasswordBtn.addEventListener("click", () => {
		const isPwd = els.loginPassword.type === "password";
		els.loginPassword.type = isPwd ? "text" : "password";
		els.loginPassword.focus();
	});

	els.loginForm.addEventListener("submit", async (e) => {
		e.preventDefault();
		const password = els.loginPassword.value;
		if (!password) return;

		els.loginSubmitBtn.disabled = true;
		els.loginSubmitBtn.textContent = "正在验证…";
		els.authError.hidden = true;

		try {
			await apiCall({ action: "login", password });
			els.loginPassword.value = "";
			showStudioScreen();
			checkLocalDraftBanner();
			startNewPost(true);
			setMobileScreen("list");
			await loadPosts();
		} catch (err) {
			els.authError.textContent = err.message || "密码验证失败";
			els.authError.hidden = false;
			els.loginPassword.select();
		} finally {
			els.loginSubmitBtn.disabled = false;
			els.loginSubmitBtn.textContent = "解锁进入后台";
		}
	});

	els.logoutBtn.addEventListener("click", async () => {
		if (!confirmDiscardIfDirty()) return;
		try {
			await apiCall({ action: "logout" });
		} catch {
			// Ignore network errors on logout
		}
		showAuthScreen();
	});

	els.refreshPostsBtn.addEventListener("click", () => loadPosts());
	els.newPostBtn.addEventListener("click", () => startNewPost());

	els.postSearchInput.addEventListener("input", () => {
		state.search = els.postSearchInput.value;
		renderPostsList();
	});

	for (const tab of document.querySelectorAll(".filter-tab")) {
		tab.addEventListener("click", () => {
			for (const t of document.querySelectorAll(".filter-tab")) {
				t.classList.remove("is-active");
			}
			tab.classList.add("is-active");
			state.filter = tab.getAttribute("data-filter") || "all";
			renderPostsList();
		});
	}

	els.restoreDraftBtn.addEventListener("click", restoreLocalDraft);
	els.discardDraftBtn.addEventListener("click", () => {
		if (window.confirm("确定丢弃这份本机未提交草稿吗？")) {
			clearLocalDraft();
		}
	});

	els.mobileBackBtn.addEventListener("click", () => {
		saveDraftToLocal();
		checkLocalDraftBanner();
		setMobileScreen("list");
	});

	els.desktopSidebarToggle.addEventListener("click", () => {
		els.studioShell.classList.toggle("sidebar-collapsed");
	});

	els.toggleSplitPreviewBtn.addEventListener("click", () => {
		state.splitPreview = !state.splitPreview;
		els.previewPane.hidden = !state.splitPreview;
		els.toggleSplitPreviewBtn.classList.toggle("is-active", state.splitPreview);
		if (state.splitPreview) {
			renderLivePreview();
		}
	});

	els.togglePropsPanelBtn.addEventListener("click", () => {
		state.propsOpen = !state.propsOpen;
		els.propsPanel.hidden = !state.propsOpen;
		els.togglePropsPanelBtn.classList.toggle("is-active", state.propsOpen);
	});

	for (const btn of document.querySelectorAll("[data-mobile-tab-btn]")) {
		btn.addEventListener("click", () => {
			setMobileTab(btn.getAttribute("data-mobile-tab-btn") || "write");
		});
	}

	// Editor changes
	els.titleInput.addEventListener("input", () => {
		scheduleLocalAutosave();
		if (state.splitPreview) renderLivePreview();
	});

	els.bodyTextarea.addEventListener("input", () => {
		updateWordCountUI();
		scheduleLocalAutosave();
		if (state.splitPreview) renderLivePreview();
	});

	// Keyboard shortcuts in editor
	els.bodyTextarea.addEventListener("keydown", (e) => {
		if (e.key === "Tab") {
			e.preventDefault();
			insertAtCursor(els.bodyTextarea, "  ");
			scheduleLocalAutosave();
			return;
		}
		if (e.ctrlKey || e.metaKey) {
			const key = e.key.toLowerCase();
			if (key === "b") {
				e.preventDefault();
				applyMarkdownFormat("bold");
			} else if (key === "i") {
				e.preventDefault();
				applyMarkdownFormat("italic");
			} else if (key === "k") {
				e.preventDefault();
				applyMarkdownFormat("link");
			}
		}
	});

	// Global Ctrl/Cmd + S shortcut
	window.addEventListener("keydown", (e) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
			if (els.studioShell.hidden) return;
			e.preventDefault();
			const keepAsDraft = state.current.isNew ? true : state.current.draft;
			savePostToGitHub({ asDraft: keepAsDraft });
		}
	});

	// Paste screenshot directly into textarea
	els.bodyTextarea.addEventListener("paste", (e) => {
		const items = e.clipboardData?.items;
		if (!items) return;
		const imgFiles = [];
		for (const item of items) {
			if (item.type.startsWith("image/")) {
				const f = item.getAsFile();
				if (f) imgFiles.push(f);
			}
		}
		if (imgFiles.length > 0) {
			e.preventDefault();
			handleInlineImagesUpload(imgFiles);
		}
	});

	// Drag and drop images onto editor
	els.editorPane.addEventListener("dragover", (e) => {
		if (e.dataTransfer?.types?.includes("Files")) {
			e.preventDefault();
			els.editorPane.classList.add("is-dragover");
		}
	});
	els.editorPane.addEventListener("dragleave", () => {
		els.editorPane.classList.remove("is-dragover");
	});
	els.editorPane.addEventListener("drop", (e) => {
		els.editorPane.classList.remove("is-dragover");
		if (e.dataTransfer?.files?.length) {
			const hasImg = [...e.dataTransfer.files].some((f) =>
				f.type.startsWith("image/"),
			);
			if (hasImg) {
				e.preventDefault();
				handleInlineImagesUpload(e.dataTransfer.files);
			}
		}
	});

	// Toolbar formatting buttons
	for (const btn of document.querySelectorAll("[data-md-action]")) {
		btn.addEventListener("click", () => {
			applyMarkdownFormat(btn.getAttribute("data-md-action"));
		});
	}

	// Inline photo picker
	els.uploadInlineImageBtn.addEventListener("click", () => {
		els.inlineImageFileInput.click();
	});
	els.inlineImageFileInput.addEventListener("change", () => {
		if (els.inlineImageFileInput.files?.length) {
			handleInlineImagesUpload(els.inlineImageFileInput.files);
		}
	});

	// Metadata properties inputs
	els.slugInput.addEventListener("input", () => {
		updateSlugIndicators();
		scheduleLocalAutosave();
	});

	els.autoSlugBtn.addEventListener("click", () => {
		els.slugInput.value = generateAutoSlug(
			els.titleInput.value,
			els.publishedInput.value,
		);
		updateSlugIndicators();
		scheduleLocalAutosave();
	});

	els.publishedInput.addEventListener("change", () => {
		scheduleLocalAutosave();
		if (state.splitPreview) renderLivePreview();
	});

	els.updatedInput.addEventListener("change", () => {
		scheduleLocalAutosave();
	});

	els.setUpdatedTodayBtn.addEventListener("click", () => {
		els.updatedInput.value = getLocalToday();
		scheduleLocalAutosave();
	});

	els.categoryInput.addEventListener("input", () => {
		renderTaxonomySuggestions();
		scheduleLocalAutosave();
		if (state.splitPreview) renderLivePreview();
	});

	els.addTagBtn.addEventListener("click", () => {
		addTag(els.tagNewInput.value);
		els.tagNewInput.value = "";
		els.tagNewInput.focus();
	});

	els.tagNewInput.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			addTag(els.tagNewInput.value);
			els.tagNewInput.value = "";
		}
	});

	els.descriptionInput.addEventListener("input", () => {
		scheduleLocalAutosave();
	});

	els.extractDescBtn.addEventListener("click", () => {
		const plain = els.bodyTextarea.value
			.replace(/```[\s\S]*?```/g, " ")
			.replace(/!\[[^\]]*]\([^)]*\)/g, " ")
			.replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
			.replace(/<[^>]+>/g, " ")
			.replace(/^[#>*\-\d.\s`]+/gm, " ")
			.replace(/\s+/g, " ")
			.trim();
		if (!plain) {
			showToast("正文还没有可提取的文字", "error");
			return;
		}
		els.descriptionInput.value = plain.slice(0, 78);
		scheduleLocalAutosave();
		showToast("已提取文章摘要", "success");
	});

	els.imageInput.addEventListener("input", () => {
		updateCoverPreview();
		scheduleLocalAutosave();
		if (state.splitPreview) renderLivePreview();
	});

	els.uploadCoverBtn.addEventListener("click", () => {
		els.coverFileInput.click();
	});
	els.coverFileInput.addEventListener("change", () => {
		if (els.coverFileInput.files?.[0]) {
			handleCoverImageUpload(els.coverFileInput.files[0]);
		}
	});

	els.clearCoverBtn.addEventListener("click", () => {
		els.imageInput.value = "";
		state.current.image = "";
		updateCoverPreview();
		scheduleLocalAutosave();
		if (state.splitPreview) renderLivePreview();
	});

	els.langSelect.addEventListener("change", () => {
		scheduleLocalAutosave();
	});

	// Publish / Draft / Delete
	els.saveDraftBtn.addEventListener("click", () => {
		savePostToGitHub({ asDraft: true });
	});
	els.publishPostBtn.addEventListener("click", () => {
		savePostToGitHub({ asDraft: false });
	});
	els.deletePostBtn.addEventListener("click", deleteCurrentPost);

	// Warn before closing tab if dirty
	window.addEventListener("beforeunload", (e) => {
		if (state.isDirty) {
			saveDraftToLocal();
			e.preventDefault();
			e.returnValue = "";
		}
	});
}

async function init() {
	bindEvents();
	try {
		const resp = await fetch("/api/cms?action=status", {
			credentials: "same-origin",
		});
		const status = await resp.json();

		if (!status.configured && Array.isArray(status.missingEnv)) {
			els.envAlertDetail.innerHTML = `检测到 Vercel 尚未配置环境变量：${status.missingEnv.map((k) => `<code>${escapeHtml(k)}</code>`).join("、")}。配置并重新部署后即可使用密码登录。`;
			els.envAlert.hidden = false;
		} else {
			els.envAlert.hidden = true;
		}

		if (status.authenticated) {
			showStudioScreen();
			checkLocalDraftBanner();
			startNewPost(true);
			setMobileScreen("list");
			await loadPosts();
		} else {
			showAuthScreen();
		}
	} catch {
		showAuthScreen();
	}
}

init();
