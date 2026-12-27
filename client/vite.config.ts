import { defineConfig, loadEnv } from "vite";
import { Buffer } from "node:buffer";

const backendProxy = {
	target: "http://localhost:2567",
	changeOrigin: true,
	ws: true,
	rewrite: (path: string) => path.replace(/^\/colyseus/, "")
};

export default defineConfig(({ mode, command }) => {
	const env = loadEnv(mode, ".", "VITE_");
	const publicKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
	if (command === "build" && process.env.VERCEL_ENV === "production") {
		if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.VITE_SUPABASE_URL?.trim() || "") || !publicKey) {
			throw new Error("Produção: configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY na Vercel.");
		}
		const endpoint = new URL(env.VITE_SERVER_URL?.trim() || "about:blank");
		if (endpoint.protocol !== "wss:" || !endpoint.hostname) {
			throw new Error("Produção: configure VITE_SERVER_URL com o endereço wss:// do servidor.");
		}
	}
	if (publicKey && !publicKey.startsWith("sb_publishable_")) {
		let publicRole = false;
		try {
			publicRole = JSON.parse(Buffer.from(publicKey.split(".")[1] || "", "base64url").toString()).role === "anon";
		} catch { publicRole = false; }
		if (!publicRole) throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY deve ser publishable ou anon. Chaves secret/service_role sao proibidas no cliente.");
	}
	return {
	plugins: [{
		name: "account-public-pages",
		transformIndexHtml: {
			order: "pre",
			handler(html) {
				if (html.includes('src="/src/account.ts"')) return;
				return [{ tag: "script", attrs: { type: "module", src: "/src/account.ts" }, injectTo: "body" }];
			}
		},
		configureServer(server) {
			server.middlewares.use((request, _response, next) => {
				if (request.url === "/static/account.js") request.url = "/src/account.ts";
				next();
			});
		}
	}],
	root: ".",
	resolve: {
		extensions: [".mts", ".ts", ".mjs", ".js", ".tsx", ".jsx", ".json"]
	},
	server: {
		host: true,
		port: 5173,
		proxy: {
			"/colyseus": backendProxy
		}
	},
	preview: {
		host: true,
		port: 4173,
		proxy: {
			"/colyseus": backendProxy
		}
	},
	build: {
		assetsDir: "static",
		rollupOptions: {
			input: {
				account: "account.html",
				accountBridge: "src/account.ts",
				index: "index.html",
				lobby: "lobby.html",
				soloLobby: "solo-lobby.html",
				game: "game.html",
				manual: "manual.html",
				stats: "stats.html"
			},
			output: {
				entryFileNames: chunk => chunk.name === "accountBridge" ? "static/account.js" : "static/[name]-[hash].js"
			}
		},
		sourcemap: true
	}
	};
});
