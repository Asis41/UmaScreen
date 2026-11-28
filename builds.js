// Named skill lists shared by every configuration: { "<build>": ["Skill name", ...] }.
// They come from the renderer, so keep only well-formed, bounded data.
function cleanBuilds(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj).slice(0, 200)) {
    const name = k.trim();
    if (!name || name.length > 60 || !Array.isArray(v)) continue;
    out[name] = [...new Set(v.filter((s) => typeof s === 'string' && s && s.length <= 100))].slice(0, 300);
  }
  return out;
}

// plain text to share a build (Discord, WhatsApp…): first line the name, then one "- Skill" per line
const buildText = (name, list) => [`UmaScreen build: ${name}`, ...list.map((n) => `- ${n}`)].join('\n');
function parseBuild(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const name = lines[0].replace(/^UmaScreen build:\s*/i, '').slice(0, 60).trim();
  return name ? { name, skills: lines.slice(1).map((l) => l.replace(/^[-*•]\s*/, '')).filter(Boolean) } : null;
}

if (typeof module !== 'undefined') module.exports = { cleanBuilds, buildText, parseBuild };
