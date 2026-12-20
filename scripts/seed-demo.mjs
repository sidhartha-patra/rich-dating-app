const base = process.env.BASE_URL ?? "http://127.0.0.1:8080";
const names = ["Asha", "Rohan", "Meera", "Arjun", "Diya", "Kabir", "Nina", "Ishaan"];
for (const [index, name] of names.entries()) {
  const request = (path, token, body, method = "POST") => fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const login = await request("/auth/dev", undefined, { email: `demo${index}@example.test`, adult: true });
  if (!login.ok) throw new Error(`Dev auth unavailable: ${login.status}. Set ALLOW_DEV_AUTH=true on the local backend.`);
  const data = await login.json();
  await request("/consent", data.token, { noticeVersion: "2026-12", purposes: { dating: true } });
  const profile = await request("/profile", data.token, { displayName: name, intent: "relationship", prompts: { weekend: "Board games", food: "Biryani", values: "Kindness" } }, "PUT");
  if (!profile.ok) throw new Error(`Profile seed failed: ${profile.status}`);
}
console.log(`Created ${names.length} synthetic adult demo profiles.`);
