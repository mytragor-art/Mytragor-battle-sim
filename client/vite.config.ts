import { defineConfig, loadEnv } from "vite";
import { Buffer } from "node:buffer";

const backendProxy = {
	target: "http://localhost:2567",
	changeOrigin: true,
	ws: true,
	rewrite: (path: string) => path.replace(/^\/colyseus/, "")
};

export default defineConfig(({ mode }) => {
	const publicKey = loadEnv(mode, ".", "VITE_").VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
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
