export async function clearAppCaches(): Promise<void> {
  if (typeof caches === "undefined") return;

  try {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.map((name) => caches.delete(name)));
  } catch (error) {
    // The Supabase session is already signed out; a failed cache purge must not block logout.
    console.warn("تعذر مسح ذاكرة التطبيق المؤقتة:", error);
  }
}
