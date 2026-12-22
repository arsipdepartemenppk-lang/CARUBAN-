export interface Env {
  ASSETS: Fetcher;
  XENDIT_SECRET_KEY: string;
  XENDIT_CALLBACK_TOKEN: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // 1. Endpoint webhook Xendit
    if (url.pathname === "/api/marketplace/payment/webhook/xendit" && request.method === "POST") {
      const token = request.headers.get("x-callback-token");
      if (!env.XENDIT_CALLBACK_TOKEN || token !== env.XENDIT_CALLBACK_TOKEN) {
        return new Response("Invalid callback token", { status: 403 });
      }
      const payload = await request.json();
      // TODO: Tambahkan logika update status pesanan lunas di sini
      return new Response(JSON.stringify({ received: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // 2. Teruskan semua request lain (HTML/JS/CSS) ke aset statis frontend
    return env.ASSETS.fetch(request);
  },
};
