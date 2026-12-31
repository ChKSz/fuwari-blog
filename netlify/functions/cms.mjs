import handler from "../../api/cms.js";

export default async (request) => {
	const url = new URL(request.url);
	const headers = {};
	for (const [key, value] of request.headers.entries()) {
		headers[key.toLowerCase()] = value;
	}
	if (!headers.host && url.host) {
		headers.host = url.host;
	}
	if (!headers["x-forwarded-proto"] && url.protocol === "https:") {
		headers["x-forwarded-proto"] = "https";
	}

	const method = request.method || "GET";
	const rawBody =
		method === "GET" || method === "HEAD" ? undefined : await request.text();

	let statusCode = 200;
	const resHeaders = new Headers();
	let responseBody = "";

	const req = {
		method,
		url: `${url.pathname}${url.search}`,
		headers,
		body: rawBody,
	};

	const res = {
		get statusCode() {
			return statusCode;
		},
		set statusCode(code) {
			statusCode = code;
		},
		setHeader(name, value) {
			if (Array.isArray(value)) {
				resHeaders.delete(name);
				for (const item of value) {
					resHeaders.append(name, String(item));
				}
			} else {
				resHeaders.set(name, String(value));
			}
		},
		end(chunk) {
			responseBody = chunk ?? "";
		},
	};

	await handler(req, res);

	return new Response(responseBody, {
		status: statusCode,
		headers: resHeaders,
	});
};

export const config = {
	path: "/api/cms",
};
