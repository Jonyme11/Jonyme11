// Rebuilds assets/board-activity.svg from live GitHub data.
// Runs nightly in GitHub Actions (see .github/workflows/profile.yml).
// Uses GraphQL when GITHUB_TOKEN is set, otherwise public REST + the public contributions page.
// No dependencies: Node 18+.
import { writeFile } from "node:fs/promises";

const USER = process.env.PROFILE_USER || "Jonyme11";
const TOKEN = process.env.GITHUB_TOKEN || "";
const OUT = new URL("../assets/board-activity.svg", import.meta.url);
const UA = { "User-Agent": "profile-readme-builder" };

async function viaGraphQL() {
  const query = `query($login:String!){ user(login:$login){
    followers{totalCount}
    repositories(ownerAffiliations:OWNER, privacy:PUBLIC, isFork:false, first:100){
      totalCount nodes{ stargazerCount primaryLanguage{name} } }
    contributionsCollection{ contributionCalendar{ totalContributions
      weeks{ contributionDays{ contributionCount date } } } } } }`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { ...UA, Authorization: `bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { login: USER } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors || res.status));
  const u = json.data.user;
  const cal = u.contributionsCollection.contributionCalendar;
  const max = Math.max(1, ...cal.weeks.flatMap(w => w.contributionDays.map(d => d.contributionCount)));
  const weeks = cal.weeks.map(w => w.contributionDays.map(d =>
    d.contributionCount === 0 ? 0 : Math.min(4, Math.ceil((d.contributionCount / max) * 4))));
  return {
    total: cal.totalContributions,
    weeks,
    repos: u.repositories.totalCount,
    stars: u.repositories.nodes.reduce((s, r) => s + r.stargazerCount, 0),
    followers: u.followers.totalCount,
    langs: u.repositories.nodes.map(r => r.primaryLanguage?.name).filter(Boolean),
  };
}

async function viaPublic() {
  const [userRes, reposRes, calRes] = await Promise.all([
    fetch(`https://api.github.com/users/${USER}`, { headers: UA }),
    fetch(`https://api.github.com/users/${USER}/repos?per_page=100&type=owner`, { headers: UA }),
    fetch(`https://github.com/users/${USER}/contributions`, { headers: UA }),
  ]);
  const user = await userRes.json();
  const repos = (await reposRes.json()).filter(r => !r.fork);
  const html = await calRes.text();

  // Cells look like: <td ... data-date="2026-01-04" id="..." data-level="2" ...>
  const cells = [...html.matchAll(/<td[^>]*?data-date="(\d{4}-\d\d-\d\d)"[^>]*?data-level="(\d)"/g)]
    .map(m => ({ date: m[1], level: +m[2] }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const weeks = [];
  for (const c of cells) {
    const wd = new Date(c.date + "T00:00:00Z").getUTCDay();
    if (wd === 0 || weeks.length === 0) weeks.push([]);
    weeks[weeks.length - 1][wd] = c.level;
  }
  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in the last year/);
  return {
    total: totalMatch ? +totalMatch[1].replace(/,/g, "") : 0,
    weeks,
    repos: repos.length,
    stars: repos.reduce((s, r) => s + r.stargazers_count, 0),
    followers: user.followers ?? 0,
    langs: repos.map(r => r.language).filter(Boolean),
  };
}

function topLangs(langs, n = 3) {
  const count = {};
  for (const l of langs) count[l] = (count[l] || 0) + 1;
  return Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, n).map(([l]) => l);
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function render(d) {
  const W = 840, H = 250, cell = 11, gap = 3, step = cell + gap;
  const weeks = d.weeks.slice(-53);
  const x0 = Math.round((W - weeks.length * step + gap) / 2), y0 = 52;
  const gold = ["", "#5C4D1C", "#8C7424", "#B8962E", "#D4AF37"];
  let cells = "";
  weeks.forEach((w, wi) => {
    for (let di = 0; di < 7; di++) {
      const lvl = w[di];
      if (lvl === undefined) continue;
      const fill = lvl > 0 ? gold[lvl] : ((wi + di) % 2 ? "#24201C" : "#1C1916");
      cells += `<rect x="${x0 + wi * step}" y="${y0 + di * step}" width="${cell}" height="${cell}" rx="2" fill="${fill}"/>`;
    }
  });
  const stats = [
    [d.total.toLocaleString("en-US"), "contributions, last year"],
    [d.repos, "public repos"],
    [d.stars, "stars earned"],
    [weeks.flat().filter(l => l > 0).length, "active days"],
  ];
  const statSvg = stats.map(([v, l], i) => {
    const x = 24 + i * 150;
    return `<text x="${x}" y="196" class="serif" font-size="24" fill="#D4AF37">${esc(v)}</text>
    <text x="${x}" y="216" class="sans" font-size="12" fill="#A89F8E">${esc(l)}</text>`;
  }).join("\n    ");
  const langs = topLangs(d.langs).join(" · ") || "—";
  const updated = new Date().toISOString().slice(0, 10);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t">
  <title id="t">Board activity: ${esc(d.total)} contributions in the last year, ${esc(d.repos)} public repos, ${esc(d.stars)} stars</title>
  <defs><style>
    .serif{font-family:Georgia,'Times New Roman',serif}
    .sans{font-family:'Segoe UI',Helvetica,Arial,sans-serif}
    .mono{font-family:Consolas,'SFMono-Regular',Menlo,'Courier New',monospace}
  </style></defs>
  <rect width="${W}" height="${H}" rx="16" fill="#14120F"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="15.5" fill="none" stroke="#3A342C"/>
  <text x="24" y="34" class="sans" font-size="12" letter-spacing="3" fill="#D4AF37">BOARD ACTIVITY</text>
  <text x="${W - 24}" y="34" class="mono" font-size="11" fill="#7D7466" text-anchor="end">updated ${updated} · rebuilt nightly</text>
  ${cells}
    ${statSvg}
  <text x="${W - 24}" y="196" class="sans" font-size="14" fill="#EDE4D3" text-anchor="end">${esc(langs)}</text>
  <text x="${W - 24}" y="216" class="sans" font-size="12" fill="#A89F8E" text-anchor="end">most-used languages</text>
</svg>
`;
}

let data;
if (TOKEN) {
  try { data = await viaGraphQL(); }
  catch (e) { console.warn("GraphQL failed, falling back to public data:", e.message); }
}
data ??= await viaPublic();
await writeFile(OUT, render(data));
console.log(`board-activity.svg: ${data.total} contributions, ${data.repos} repos, ${data.stars} stars, ${data.weeks.length} weeks`);
