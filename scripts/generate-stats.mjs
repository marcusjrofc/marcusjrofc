import fs from 'node:fs/promises';
import path from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'marcusjrofc';
const TOKEN = process.env.GITHUB_TOKEN;

if (!TOKEN) {
  throw new Error('GITHUB_TOKEN não definido.');
}

const query = `
  query($login: String!) {
    user(login: $login) {
      followers { totalCount }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
      repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
        nodes {
          name
          stargazerCount
          forkCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
    }
  }
`;

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDate(dateStr) {
  const [, month, day] = dateStr.split('-');
  return `${day}/${month}`;
}

function truncate(text, max = 14) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function getTier(value, thresholds) {
  if (value >= thresholds[3]) return { label: 'SS', color: '#00ff88' };
  if (value >= thresholds[2]) return { label: 'S', color: '#00f0ff' };
  if (value >= thresholds[1]) return { label: 'A', color: '#bd00ff' };
  if (value >= thresholds[0]) return { label: 'B', color: '#38bdf8' };
  return { label: 'C', color: '#6e7681' };
}

async function fetchGitHubData() {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': `${USERNAME}-profile-stats`,
    },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  });

  if (!res.ok) {
    throw new Error(`Erro HTTP ${res.status}: ${await res.text()}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`Erro GraphQL: ${JSON.stringify(json.errors)}`);
  }
  if (!json.data?.user) {
    throw new Error(`Usuário ${USERNAME} não encontrado.`);
  }
  return json.data.user;
}

function renderStatsCard(stats) {
  const score =
    stats.totalContributions +
    stats.totalStars * 5 +
    stats.totalPRs * 3 +
    stats.totalRepos * 2;

  const rankInfo =
    score >= 600 ? { rank: 'S+', pct: 0.96 } :
    score >= 300 ? { rank: 'S', pct: 0.85 } :
    score >= 150 ? { rank: 'A+', pct: 0.72 } :
    score >= 60 ? { rank: 'A', pct: 0.58 } :
    score >= 25 ? { rank: 'B+', pct: 0.44 } :
    { rank: 'B', pct: 0.30 };

  const r = 46;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - rankInfo.pct);

  const rows = [
    ['Estrelas', stats.totalStars],
    ['Contribuições (ano)', stats.totalContributions],
    ['Commits (ano)', stats.totalCommits],
    ['Pull Requests', stats.totalPRs],
    ['Repositórios públicos', stats.totalRepos],
  ]
    .map(([label, val], i) => {
      const y = 84 + i * 22;
      return `
  <text x="24" y="${y}" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="12">${esc(label)}</text>
  <text x="304" y="${y}" text-anchor="end" fill="#e6edf3" font-family="'JetBrains Mono','Fira Code',monospace" font-size="13" font-weight="700">${esc(val)}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 495 195" width="495" height="195" role="img" aria-label="GitHub Stats">
  <defs>
    <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00f0ff"/>
      <stop offset="100%" stop-color="#bd00ff"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="493" height="193" rx="10" fill="#0d1117" stroke="#00f0ff" stroke-opacity="0.7" stroke-width="1.5"/>
  <text x="24" y="34" fill="#00f0ff" font-family="'JetBrains Mono','Fira Code',monospace" font-size="15" font-weight="700" letter-spacing="1">ESTATÍSTICAS DO GITHUB</text>
  <text x="24" y="52" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="10">@${esc(USERNAME)} · DADOS PÚBLICOS</text>
  ${rows}
  <circle cx="398" cy="108" r="${r}" fill="none" stroke="#1f2937" stroke-width="7"/>
  <circle cx="398" cy="108" r="${r}" fill="none" stroke="url(#ringGrad)" stroke-width="7" stroke-linecap="round"
    stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 398 108)"/>
  <text x="398" y="116" text-anchor="middle" fill="#e6edf3" font-family="'Segoe UI','Inter',sans-serif" font-size="26" font-weight="800">${esc(rankInfo.rank)}</text>
  <text x="398" y="175" text-anchor="middle" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="10">SEGUIDORES: ${esc(stats.followers)}</text>
</svg>`;
}

function renderTopLangsCard(topLangs) {
  const totalBytes = topLangs.reduce((sum, l) => sum + l.size, 0) || 1;
  const barX = 24;
  const barW = 447;

  let curX = barX;
  const segments = topLangs.length
    ? topLangs
        .map((lang, idx) => {
          const segW =
            idx === topLangs.length - 1
              ? Math.max(0, barX + barW - curX)
              : (lang.size / totalBytes) * barW;
          const x = curX;
          curX += segW;
          return `<rect x="${x.toFixed(2)}" y="54" width="${segW.toFixed(2)}" height="10" fill="${esc(lang.color)}"/>`;
        })
        .join('')
    : `<rect x="${barX}" y="54" width="${barW}" height="10" fill="#1f2937"/>`;

  const legend = topLangs.length
    ? topLangs
        .map((lang, i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const x = col === 0 ? 24 : 258;
          const y = 96 + row * 32;
          const pct = ((lang.size / totalBytes) * 100).toFixed(1);
          return `
  <circle cx="${x + 6}" cy="${y - 4}" r="5" fill="${esc(lang.color)}"/>
  <text x="${x + 19}" y="${y}" fill="#e6edf3" font-family="'JetBrains Mono','Fira Code',monospace" font-size="12" font-weight="600">${esc(truncate(lang.name))}</text>
  <text x="${x + 19}" y="${y + 15}" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="10">${pct}%</text>`;
        })
        .join('')
    : `<text x="24" y="102" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="12">Sem dados públicos de linguagem.</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 495 195" width="495" height="195" role="img" aria-label="Top Languages">
  <defs>
    <clipPath id="barClip">
      <rect x="${barX}" y="54" width="${barW}" height="10" rx="5"/>
    </clipPath>
  </defs>
  <rect x="1" y="1" width="493" height="193" rx="10" fill="#0d1117" stroke="#00f0ff" stroke-opacity="0.7" stroke-width="1.5"/>
  <text x="24" y="34" fill="#00f0ff" font-family="'JetBrains Mono','Fira Code',monospace" font-size="15" font-weight="700" letter-spacing="1">LINGUAGENS MAIS USADAS</text>
  <g clip-path="url(#barClip)">${segments}</g>
  ${legend}
</svg>`;
}

function renderActivityGraph(recentDays) {
  const w = 900;
  const h = 260;
  const padL = 50;
  const padR = 28;
  const padT = 60;
  const padB = 42;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxDay = Math.max(0, ...recentDays.map((d) => d.contributionCount));
  const yMax = Math.max(4, Math.ceil(maxDay / 4) * 4);
  const periodTotal = recentDays.reduce((sum, d) => sum + d.contributionCount, 0);

  const grid = [0, 1, 2, 3, 4]
    .map((step) => {
      const val = (yMax / 4) * step;
      const y = padT + plotH - (val / yMax) * plotH;
      return `
  <line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="#1f2937" stroke-dasharray="4 4"/>
  <text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="10">${Math.round(val)}</text>`;
    })
    .join('');

  const stepX = recentDays.length > 1 ? plotW / (recentDays.length - 1) : 0;
  const pts = recentDays.map((d, i) => ({
    x: padL + i * stepX,
    y: padT + plotH - (d.contributionCount / yMax) * plotH,
    count: d.contributionCount,
    date: d.date,
  }));

  const linePts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPts = `${padL},${padT + plotH} ${linePts} ${(padL + plotW).toFixed(1)},${padT + plotH}`;

  const dots = pts
    .map((p) =>
      p.count > 0
        ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="#00f0ff" stroke="#0d1117" stroke-width="1.2"/>`
        : `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2" fill="#30363d"/>`
    )
    .join('');

  const xLabels = pts
    .map((p, i) =>
      i % 5 === 0 || i === pts.length - 1
        ? `<text x="${p.x.toFixed(1)}" y="${h - 18}" text-anchor="middle" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="10">${esc(formatDate(p.date))}</text>`
        : ''
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="GitHub Activity Graph">
  <defs>
    <linearGradient id="areaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#00f0ff" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#00f0ff" stop-opacity="0.02"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="10" fill="#0d1117" stroke="#00f0ff" stroke-opacity="0.7" stroke-width="1.5"/>
  <text x="28" y="34" fill="#00f0ff" font-family="'JetBrains Mono','Fira Code',monospace" font-size="14" font-weight="700" letter-spacing="1">TELEMETRIA DE CONTRIBUIÇÕES (ÚLTIMOS 30 DIAS)</text>
  <text x="${w - 28}" y="34" text-anchor="end" fill="#e6edf3" font-family="'JetBrains Mono','Fira Code',monospace" font-size="11">TOTAL: ${periodTotal}</text>
  ${grid}
  <polygon points="${areaPts}" fill="url(#areaGrad)"/>
  <polyline fill="none" stroke="#bd00ff" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${linePts}"/>
  ${dots}
  ${xLabels}
</svg>`;
}

function renderTrophiesCard(stats) {
  const items = [
    { title: 'COMMITS', value: stats.totalCommits, thresholds: [10, 50, 150, 400] },
    { title: 'REPOS', value: stats.totalRepos, thresholds: [3, 8, 15, 30] },
    { title: 'ATIVIDADE', value: stats.totalContributions, thresholds: [25, 100, 300, 700] },
    { title: 'LINGUAGENS', value: stats.langCount, thresholds: [2, 4, 6, 9] },
    { title: 'ESTRELAS', value: stats.totalStars, thresholds: [1, 10, 30, 100] },
    { title: 'SEGUIDORES', value: stats.followers, thresholds: [1, 10, 30, 100] },
  ];

  const cardW = 134;
  const gap = 12;
  const startX = 18;

  const cards = items
    .map((item, idx) => {
      const tier = getTier(item.value, item.thresholds);
      const x = startX + idx * (cardW + gap);
      const cx = x + cardW / 2;
      const cy = 68;
      const hex = `${cx},${cy - 22} ${cx + 19},${cy - 11} ${cx + 19},${cy + 11} ${cx},${cy + 22} ${cx - 19},${cy + 11} ${cx - 19},${cy - 11}`;
      return `
  <rect x="${x}" y="20" width="${cardW}" height="130" rx="10" fill="#161b22" stroke="${tier.color}" stroke-opacity="0.65" stroke-width="1.3"/>
  <rect x="${x}" y="20" width="${cardW}" height="4" rx="2" fill="${tier.color}"/>
  <polygon points="${hex}" fill="#0d1117" stroke="${tier.color}" stroke-width="2"/>
  <text x="${cx}" y="${cy + 6}" text-anchor="middle" fill="${tier.color}" font-family="'Segoe UI','Inter',sans-serif" font-size="16" font-weight="800">${tier.label}</text>
  <text x="${cx}" y="113" text-anchor="middle" fill="#8b949e" font-family="'JetBrains Mono','Fira Code',monospace" font-size="10" letter-spacing="1">${esc(item.title)}</text>
  <text x="${cx}" y="136" text-anchor="middle" fill="#e6edf3" font-family="'JetBrains Mono','Fira Code',monospace" font-size="18" font-weight="700">${esc(item.value)}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 170" width="900" height="170" role="img" aria-label="GitHub Trophies">
  <rect x="1" y="1" width="898" height="168" rx="10" fill="#0d1117" stroke="#00f0ff" stroke-opacity="0.4" stroke-width="1.2"/>
  ${cards}
</svg>`;
}

async function main() {
  const user = await fetchGitHubData();
  const repos = user.repositories.nodes || [];

  const langMap = new Map();
  let totalStars = 0;

  for (const repo of repos) {
    totalStars += repo.stargazerCount || 0;
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name;
      if (!name) continue;
      const prev = langMap.get(name) || { name, size: 0, color: edge.node.color || '#00f0ff' };
      prev.size += edge.size || 0;
      langMap.set(name, prev);
    }
  }

  const sortedLangs = [...langMap.values()].sort((a, b) => b.size - a.size);
  const topLangs = sortedLangs.slice(0, 6);

  const cal = user.contributionsCollection.contributionCalendar;
  const allDays = cal.weeks.flatMap((w) => w.contributionDays);
  const recentDays = allDays.slice(-30);

  const stats = {
    followers: user.followers.totalCount || 0,
    totalRepos: user.repositories.totalCount || 0,
    totalStars,
    totalCommits: user.contributionsCollection.totalCommitContributions || 0,
    totalPRs: user.contributionsCollection.totalPullRequestContributions || 0,
    totalContributions: cal.totalContributions || 0,
    langCount: sortedLangs.length,
  };

  await fs.mkdir('dist', { recursive: true });
  await Promise.all([
    fs.writeFile(path.join('dist', 'stats.svg'), renderStatsCard(stats), 'utf8'),
    fs.writeFile(path.join('dist', 'top-langs.svg'), renderTopLangsCard(topLangs), 'utf8'),
    fs.writeFile(path.join('dist', 'activity-graph.svg'), renderActivityGraph(recentDays), 'utf8'),
    fs.writeFile(path.join('dist', 'trophies.svg'), renderTrophiesCard(stats), 'utf8'),
  ]);

  console.log('SVGs gerados com sucesso em dist/', stats);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
