export async function onRequest() {
  const source = "https://github.com/nayhteta988-lab/Bee-Shwe/releases/latest/download/MyanmarBee-release.apk";
  try {
    const upstream = await fetch(source, {
      redirect: "follow",
      headers: { "User-Agent": "MyanmarBee-Download" }
    });
    if (!upstream.ok || !upstream.body) {
      return new Response("APK download is temporarily unavailable.", {
        status: 502,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
    const headers = new Headers();
    headers.set("Content-Type", "application/vnd.android.package-archive");
    headers.set("Content-Disposition", 'attachment; filename="MyanmarBee.apk"');
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    const length = upstream.headers.get("content-length");
    if (length) headers.set("Content-Length", length);
    return new Response(upstream.body, { status: 200, headers });
  } catch {
    return new Response("APK download is temporarily unavailable.", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
    });
  }
}
