import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
const auth = getAuth(app);

const firebaseConfig = {
  apiKey: "AIzaSyCh5dQVc4a9FcJ_Hax38Xz1OnhW1Jt-25g",
  authDomain: "lightning-hub-d6f23.firebaseapp.com",
  projectId: "lightning-hub-d6f23",
  storageBucket: "lightning-hub-d6f23.firebasestorage.app",
  messagingSenderId: "774280223076",
  appId: "1:774280223076:web:1c45411dab5a0f39f9c271",
  measurementId: "G-XRJHH2D986"
};

let db = null;
try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
} catch (e) {
  console.error("Firebase init error:", e);
}

const defaultBuiltins = [
  { id: "builtin-snake", title: "Neon Snake", thumb: "", desc: "Use Arrow Keys to eat food and grow.", category: "Arcade", type: "builtin", fn: "snake" },
  { id: "builtin-ttt", title: "Tic-Tac-Toe", thumb: "", desc: "Classic 2-player grid strategy.", category: "Strategy", type: "builtin", fn: "ttt" },
  { id: "builtin-clicker", title: "Speed Clicker", thumb: "", desc: "How many clicks can you get in 10s?", category: "Arcade", type: "builtin", fn: "clicker" }
];

const defaultConfig = {
  superAdmin: { email: "slytherinconor@gmail.com", pass: "zicexi23$" },
  editors: [],
  categories: ["All", "Arcade", "Strategy"]
};

window.appState = {
  ...defaultConfig,
  games: [...defaultBuiltins]
};

window.currentUser = localStorage.getItem('arcade_user_role') || null;
window.editorPanelVisible = true;
window.activeCategory = 'All';
window.sectionExpanded = true;
let isGameActive = false;
let loop;
let uploadedGameContent = null;
let editingGameId = null;

window.addEventListener('beforeunload', (e) => {
  if (!isGameActive) return;
  e.preventDefault();
  e.returnValue = 'Leave game?';
  return 'Leave game?';
});

window.addEventListener('keydown', (e) => {
  if (!isGameActive) return;
  if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'f', 'g', 'u'].includes(e.key.toLowerCase())) {
    e.preventDefault();
  }
});

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && navigator.keyboard && navigator.keyboard.unlock) {
    navigator.keyboard.unlock();
  }
});

async function loadCloudData() {
  if (!db) {
    renderAll();
    return;
  }
  try {
    // 1. Load config (admin, editors, categories)
    const configRef = doc(db, "hub", "config");
    const configSnap = await getDoc(configRef);
    let legacyGames = [];

    if (configSnap.exists()) {
      const data = configSnap.data();
      window.appState.superAdmin = data.superAdmin || defaultConfig.superAdmin;
      window.appState.editors = data.editors || [];
      window.appState.categories = data.categories || defaultConfig.categories;
      if (Array.isArray(data.games) && data.games.length > 0) {
        legacyGames = data.games;
      }
    } else {
      await setDoc(configRef, defaultConfig);
    }

    // 2. Load individual game documents from 'games' collection
    const gamesSnap = await getDocs(collection(db, "games"));
    const cloudGames = [];
    gamesSnap.forEach((docSnap) => {
      cloudGames.push({ id: docSnap.id, ...docSnap.data() });
    });

    // Migrate any old games from hub/config into individual documents automatically
    // (only when signed in so logged-out visitors don't trigger a blocked write)
    if (cloudGames.length === 0 && legacyGames.length > 0 && auth?.currentUser) {
      for (const g of legacyGames) {
        await setDoc(doc(db, "games", g.id), g);
        cloudGames.push(g);
      }
      // Clean bloated games array out of hub/config
      await setDoc(configRef, {
        superAdmin: window.appState.superAdmin,
        editors: window.appState.editors,
        categories: window.appState.categories
      });
    } else if (cloudGames.length === 0) {
      if (auth?.currentUser) {
        for (const g of defaultBuiltins) {
          await setDoc(doc(db, "games", g.id), g);
          cloudGames.push(g);
        }
      } else {
        cloudGames = [...defaultBuiltins];
      }
    }

    window.appState.games = cloudGames;
  } catch (e) {
    console.error("Cloud load error:", e);
    alert("⚠️ Cloud Load Error: " + e.message);
  }
  renderAll();
}

// Saves only settings, categories, and editor list (stays tiny)
window.saveConfigOnly = async function() {
  if (db) {
    try {
      await setDoc(doc(db, "hub", "config"), {
        superAdmin: window.appState.superAdmin,
        editors: window.appState.editors,
        categories: window.appState.categories
      });
    } catch (e) {
      alert("⚠️ Config Save Failed: " + e.message);
    }
  }
  renderAll();
};

// Saves a single game to its own document (each game gets its own 1MB limit)
window.saveSingleGame = async function(gameObj) {
  if (db) {
    try {
      await setDoc(doc(db, "games", gameObj.id), gameObj);
    } catch (e) {
      alert("⚠️ Game Save Failed: " + e.message + "\n\n(If uploading a massive HTML file over 1MB, host the file in a GitHub folder and paste the link instead!)");
      throw e;
    }
  }
};

window.setCategory = function(cat) {
  window.activeCategory = cat;
  renderAll();
};

window.toggleSection = function() {
  window.sectionExpanded = !window.sectionExpanded;
  const grid = document.getElementById('game-grid');
  const arrow = document.getElementById('section-arrow');
  if (grid && arrow) {
    grid.style.display = window.sectionExpanded ? 'grid' : 'none';
    arrow.textContent = window.sectionExpanded ? '▾' : '▸';
  }
};

window.toggleGameFullscreen = async function() {
  const target = document.querySelector('.game-frame') || document.getElementById('stage');
  if (!target) return;

  try {
    if (!document.fullscreenElement) {
      await target.requestFullscreen();
      if (navigator.keyboard && navigator.keyboard.lock) {
        await navigator.keyboard.lock(['KeyW', 'KeyT', 'KeyN']);
      }
    } else if (document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch (err) {
    console.warn("Fullscreen notice:", err.message);
  }
};

window.openLogin = function() {
  document.getElementById('login-modal').style.display = 'flex';
};

window.closeLogin = function() {
  document.getElementById('login-modal').style.display = 'none';
};

window.attemptLogin = function() {
  const email = document.getElementById('login-email').value.trim().toLowerCase();
  const pass = document.getElementById('login-pass').value;

  if (email === window.appState.superAdmin.email.toLowerCase() && pass === window.appState.superAdmin.pass) {
    window.currentUser = 'admin';
  } else if (window.appState.editors.some(u => u.email.toLowerCase() === email && u.pass === pass)) {
    window.currentUser = 'editor';
  } else {
    alert('Invalid email or passcode.');
    return;
  }

  localStorage.setItem('arcade_user_role', window.currentUser);
  window.editorPanelVisible = true;
  document.getElementById('login-email').value = '';
  document.getElementById('login-pass').value = '';
  window.closeLogin();
  renderAll();
};

window.logout = function() {
  window.currentUser = null;
  localStorage.removeItem('arcade_user_role');
  renderAll();
};

window.toggleEditorView = function() {
  window.editorPanelVisible = !window.editorPanelVisible;
  renderAll();
};

window.addCategory = async function() {
  const name = document.getElementById('c-name').value.trim();
  if (!name || window.appState.categories.includes(name)) return;
  window.appState.categories.push(name);
  document.getElementById('c-name').value = '';
  await window.saveConfigOnly();
};

window.deleteCategory = async function(cat) {
  if (cat === 'All') return;
  window.appState.categories = window.appState.categories.filter(c => c !== cat);
  if (window.activeCategory === cat) window.activeCategory = 'All';
  await window.saveConfigOnly();
};

window.handleFileDrop = function(e) {
  e.preventDefault();
  document.getElementById('drop-zone').classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = function(evt) {
      uploadedGameContent = evt.target.result;
      document.getElementById('g-title').value = file.name.replace(/\.[^/.]+$/, "");
      document.getElementById('file-status').textContent = `Loaded file: ${file.name}`;
    };
    reader.readAsText(file);
  }
};

window.handleFileSelect = function(e) {
  const file = e.target.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = function(evt) {
      uploadedGameContent = evt.target.result;
      document.getElementById('g-title').value = file.name.replace(/\.[^/.]+$/, "");
      document.getElementById('file-status').textContent = `Loaded file: ${file.name}`;
    };
    reader.readAsText(file);
  }
};

window.editGame = function(id, e) {
  e.stopPropagation();
  const game = window.appState.games.find(g => g.id === id);
  if (!game) return;

  document.getElementById('g-title').value = game.title;
  document.getElementById('g-thumb').value = game.thumb || '';
  document.getElementById('g-desc').value = game.desc || '';
  document.getElementById('g-cat').value = game.category || 'Arcade';

  if (game.type === 'inline-code') {
    document.getElementById('g-code').value = game.data || '';
    document.getElementById('g-url').value = '';
    uploadedGameContent = game.data;
  } else if (game.type === 'iframe') {
    document.getElementById('g-url').value = game.data || '';
    document.getElementById('g-code').value = '';
  }

  editingGameId = id;
  document.getElementById('submit-game-btn').textContent = 'Update Game in Cloud';
  document.getElementById('cancel-edit-btn').style.display = 'inline-block';
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.cancelEdit = function() {
  editingGameId = null;
  document.getElementById('g-title').value = '';
  document.getElementById('g-thumb').value = '';
  document.getElementById('g-desc').value = '';
  document.getElementById('g-code').value = '';
  document.getElementById('g-url').value = '';
  document.getElementById('file-status').textContent = '';
  uploadedGameContent = null;
  document.getElementById('submit-game-btn').textContent = 'Add Game to Cloud';
  document.getElementById('cancel-edit-btn').style.display = 'none';
};

window.addGame = async function() {
  const title = document.getElementById('g-title').value.trim();
  const thumb = document.getElementById('g-thumb').value.trim();
  const desc = document.getElementById('g-desc').value.trim() || 'Custom game.';
  const category = document.getElementById('g-cat').value;
  const pastedCode = document.getElementById('g-code').value.trim();
  const urlInput = document.getElementById('g-url').value.trim();

  let gamePayload = '';
  let type = 'iframe';

  if (pastedCode) {
    gamePayload = pastedCode;
    type = 'inline-code';
  } else if (uploadedGameContent) {
    gamePayload = uploadedGameContent;
    type = 'inline-code';
  } else if (urlInput) {
    gamePayload = urlInput;
    type = 'iframe';
  } else if (editingGameId) {
    const existing = window.appState.games.find(g => g.id === editingGameId);
    gamePayload = existing ? existing.data : '';
    type = existing ? existing.type : 'iframe';
  } else {
    return alert('Please drop a game file, paste game code, or provide a URL/embed link.');
  }

  if (!title) return alert('Please enter a game title.');

  try {
    if (editingGameId) {
      const index = window.appState.games.findIndex(g => g.id === editingGameId);
      if (index !== -1) {
        const updated = {
          ...window.appState.games[index],
          title, thumb, desc, category, type, data: gamePayload
        };
        await window.saveSingleGame(updated);
        window.appState.games[index] = updated;
      }
      window.cancelEdit();
    } else {
      const newGame = {
        id: 'game-' + Date.now(),
        title, thumb, desc, category, type, data: gamePayload
      };
      await window.saveSingleGame(newGame);
      window.appState.games.push(newGame);
      document.getElementById('g-title').value = '';
      document.getElementById('g-thumb').value = '';
      document.getElementById('g-desc').value = '';
      document.getElementById('g-url').value = '';
      document.getElementById('g-code').value = '';
      document.getElementById('file-status').textContent = '';
      uploadedGameContent = null;
    }
    renderAll();
  } catch (e) {
    // Error already alerted in saveSingleGame
  }
};

window.deleteGame = async function(id, e) {
  e.stopPropagation();
  if (!confirm("Are you sure you want to delete this game?")) return;
  if (editingGameId === id) window.cancelEdit();
  try {
    if (db) await deleteDoc(doc(db, "games", id));
    window.appState.games = window.appState.games.filter(g => g.id !== id);
    renderAll();
  } catch (err) {
    alert("⚠️ Failed to delete game: " + err.message);
  }
};

window.addEditor = async function() {
  if (window.currentUser !== 'admin') return;
  const email = document.getElementById('u-email').value.trim();
  const pass = document.getElementById('u-pass').value.trim();
  if (!email || !pass) return;
  window.appState.editors.push({ email, pass });
  document.getElementById('u-email').value = '';
  document.getElementById('u-pass').value = '';
  await window.saveConfigOnly();
};

window.removeEditor = async function(index) {
  if (window.currentUser !== 'admin') return;
  window.appState.editors.splice(index, 1);
  await window.saveConfigOnly();
};

window.renderAll = function() {
  const panel = document.getElementById('editor-panel');
  const authBtn = document.getElementById('auth-btn');
  const toggleBtn = document.getElementById('toggle-editor-btn');
  const roleBadge = document.getElementById('role-badge');
  const adminBox = document.getElementById('admin-access-box');

  if (window.currentUser) {
    authBtn.style.display = 'none';
    toggleBtn.style.display = 'inline-block';
    toggleBtn.textContent = window.editorPanelVisible ? '👁️ Player View' : '🛠️ Show Editor';
    roleBadge.textContent = window.currentUser === 'admin' ? '👑 Owner' : '✏️ Editor';

    if (window.editorPanelVisible) {
      panel.style.display = 'block';
      adminBox.style.display = window.currentUser === 'admin' ? 'block' : 'none';
    } else {
      panel.style.display = 'none';
    }
  } else {
    panel.style.display = 'none';
    toggleBtn.style.display = 'none';
    authBtn.style.display = 'inline-block';
    roleBadge.textContent = '';
  }

  const catSelect = document.getElementById('g-cat');
  const catList = document.getElementById('cat-list');
  if (catSelect && catList) {
    catSelect.innerHTML = '';
    catList.innerHTML = '';
    window.appState.categories.filter(c => c !== 'All').forEach(c => {
      catSelect.innerHTML += `<option value="${c}">${c}</option>`;
      catList.innerHTML += `<span class="tab" style="font-size:0.75rem;">${c} <b onclick="deleteCategory('${c}')" style="color:#ef4444;margin-left:4px;cursor:pointer;">×</b></span>`;
    });
  }

  const tabsEl = document.getElementById('category-tabs');
  if (tabsEl) {
    tabsEl.innerHTML = '';
    window.appState.categories.forEach(cat => {
      const btn = document.createElement('button');
      btn.className = 'tab' + (window.activeCategory === cat ? ' active' : '');
      btn.textContent = cat;
      btn.onclick = () => { window.activeCategory = cat; window.renderAll(); };
      tabsEl.appendChild(btn);
    });
  }

  const edList = document.getElementById('editor-list');
  if (edList) {
    edList.innerHTML = '';
    window.appState.editors.forEach((ed, idx) => {
      edList.innerHTML += `<li><span>${ed.email}</span> <button class="action-btn del" style="position:static;" onclick="removeEditor(${idx})">Remove</button></li>`;
    });
  }

  const searchQuery = (document.getElementById('search-input')?.value || '').toLowerCase();
  const sortMode = document.getElementById('sort-select')?.value || 'default';

  let filtered = window.appState.games.filter(g => {
    const matchesCat = window.activeCategory === 'All' || g.category === window.activeCategory;
    const matchesSearch = g.title.toLowerCase().includes(searchQuery) || (g.desc && g.desc.toLowerCase().includes(searchQuery));
    return matchesCat && matchesSearch;
  });

  if (sortMode === 'az') {
    filtered = [...filtered].sort((a, b) => a.title.localeCompare(b.title));
  } else if (sortMode === 'za') {
    filtered = [...filtered].sort((a, b) => b.title.localeCompare(a.title));
  }

  const secTitle = document.getElementById('section-title');
  if (secTitle) {
    const label = window.activeCategory === 'All' ? 'All Games' : window.activeCategory;
    secTitle.textContent = `${label} (${filtered.length})`;
  }

  const grid = document.getElementById('game-grid');
  if (grid) {
    grid.innerHTML = '';
    filtered.forEach(game => {
      const card = document.createElement('div');
      card.className = 'card';
      card.title = game.desc || game.title;
      card.onclick = () => launchGame(game);

      const initials = game.title.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2) || '🎮';
      const thumbHTML = game.thumb
        ? `<img src="${game.thumb}" alt="${game.title}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" /><div class="card-thumb-fallback" style="display:none;">${initials}</div>`
        : `<div class="card-thumb-fallback">${initials}</div>`;

      card.innerHTML = `
        ${(window.currentUser && window.editorPanelVisible) ? `
          <div class="card-actions">
            <button class="action-btn edit" onclick="editGame('${game.id}', event)" title="Edit Game">✎</button>
            <button class="action-btn del" onclick="deleteGame('${game.id}', event)" title="Delete Game">✕</button>
          </div>
        ` : ''}
        <div class="card-thumb">
          ${thumbHTML}
        </div>
        <div class="card-footer">
          <h3>${game.title}</h3>
        </div>
      `;
      grid.appendChild(card);
    });
  }
};

const stage = document.getElementById('stage');
window.closeStage = function() {
  clearInterval(loop);
  isGameActive = false;
  if (navigator.keyboard && navigator.keyboard.unlock) {
    navigator.keyboard.unlock();
  }
  if (stage) {
    stage.style.display = 'none';
    stage.innerHTML = '';
  }
  const browse = document.getElementById('browse-container');
  if (browse) browse.style.display = 'block';
};

function resetStage() {
  clearInterval(loop);
  isGameActive = true;
  const browse = document.getElementById('browse-container');
  if (browse) browse.style.display = 'none';
  if (stage) {
    stage.style.display = 'block';
    stage.innerHTML = '';
  }
}

function renderStageHeader(title) {
  return `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 0.5rem;">
      <button class="secondary" onclick="closeStage()">← Back to Games</button>
      <h2 style="margin: 0; font-size: 1.15rem;">${title}</h2>
      <button onclick="toggleGameFullscreen()" style="background: #3b82f6; color: white;">⛶ Fullscreen (Locks Shortcuts)</button>
    </div>
  `;
}

function launchGame(game) {
  resetStage();
  if (!stage) return;

  if (game.type === 'inline-code') {
    stage.innerHTML = renderStageHeader(game.title);
    const iframe = document.createElement('iframe');
    iframe.className = 'game-frame';
    stage.appendChild(iframe);
    iframe.contentWindow.document.open();
    iframe.contentWindow.document.write(game.data);
    iframe.contentWindow.document.close();
    return;
  }

  if (game.type === 'iframe') {
    stage.innerHTML = renderStageHeader(game.title) + `<iframe class="game-frame" src="${game.data}" allowfullscreen></iframe>`;
    return;
  }

  if (game.fn === 'snake') launchSnake(game.title);
  if (game.fn === 'ttt') launchTTT(game.title);
  if (game.fn === 'clicker') launchClicker(game.title);
}

window.launchSnake = function(title) {
  let highScore = Number(localStorage.getItem('snake_high_score')) || 0;
  stage.innerHTML = renderStageHeader(title) + `<p>Score: <span id="score">0</span> | Best: <span id="best-score">${highScore}</span></p><canvas id="c" width="400" height="400"></canvas><br><button onclick="launchSnake('${title}')">Restart</button>`;
  const ctx = document.getElementById('c').getContext('2d');
  let snake = [{x: 200, y: 200}], dir = {x: 20, y: 0}, food = {x: 100, y: 100}, score = 0;
  document.onkeydown = e => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) e.preventDefault();
    if (e.key === 'ArrowUp' && dir.y === 0) dir = {x: 0, y: -20};
    if (e.key === 'ArrowDown' && dir.y === 0) dir = {x: 0, y: 20};
    if (e.key === 'ArrowLeft' && dir.x === 0) dir = {x: -20, y: 0};
    if (e.key === 'ArrowRight' && dir.x === 0) dir = {x: 20, y: 0};
  };
  loop = setInterval(() => {
    const head = {x: snake[0].x + dir.x, y: snake[0].y + dir.y};
    if (head.x < 0 || head.x >= 400 || head.y < 0 || head.y >= 400 || snake.some(s => s.x === head.x && s.y === head.y)) {
      clearInterval(loop);
      alert('Game Over! Score: ' + score);
      return;
    }
    snake.unshift(head);
    if (head.x === food.x && head.y === food.y) {
      score += 10;
      document.getElementById('score').textContent = score;
      if (score > highScore) {
        highScore = score;
        localStorage.setItem('snake_high_score', highScore);
        document.getElementById('best-score').textContent = highScore;
      }
      food = {x: Math.floor(Math.random() * 20) * 20, y: Math.floor(Math.random() * 20) * 20};
    } else { snake.pop(); }
    ctx.fillStyle = '#020617'; ctx.fillRect(0, 0, 400, 400);
    ctx.fillStyle = '#f43f5e'; ctx.fillRect(food.x, food.y, 18, 18);
    ctx.fillStyle = '#38bdf8'; snake.forEach(s => ctx.fillRect(s.x, s.y, 18, 18));
  }, 110);
};

window.launchTTT = function(title) {
  let turn = 'X', board = Array(9).fill('');
  let stats = JSON.parse(localStorage.getItem('ttt_wins') || '{"X":0,"O":0}');
  const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

  stage.innerHTML = renderStageHeader(title) + `
    <p id="ttt-msg">Turn: X | Saved Wins — X: <span id="wx">${stats.X}</span> | O: <span id="wo">${stats.O}</span></p>
    <div class="ttt-board" id="board"></div>
    <button onclick="launchTTT('${title}')">Reset Round</button>
  `;
  const bEl = document.getElementById('board');
  board.forEach((_, i) => {
    const cell = document.createElement('div');
    cell.className = 'ttt-cell';
    cell.onclick = () => {
      if (board[i]) return;
      board[i] = turn;
      cell.textContent = turn;
      const won = wins.some(([a,b,c]) => board[a] && board[a] === board[b] && board[a] === board[c]);
      if (won) {
        stats[turn] = (stats[turn] || 0) + 1;
        localStorage.setItem('ttt_wins', JSON.stringify(stats));
        document.getElementById(`w${turn.toLowerCase()}`).textContent = stats[turn];
        document.getElementById('ttt-msg').textContent = `${turn} Wins! (Saved)`;
        board = Array(9).fill('');
        return;
      }
      turn = turn === 'X' ? 'O' : 'X';
      document.getElementById('ttt-msg').textContent = `Turn: ${turn} | Saved Wins — X: ${stats.X} | O: ${stats.O}`;
    };
    bEl.appendChild(cell);
  });
};

window.launchClicker = function(title) {
  let clicks = 0, time = 10, started = false;
  let best = Number(localStorage.getItem('clicker_best')) || 0;
  let total = Number(localStorage.getItem('clicker_total')) || 0;

  stage.innerHTML = renderStageHeader(title) + `
    <p>Time: <span id="t">10</span>s | Clicks: <span id="clk">0</span> | Best: <span id="c-best">${best}</span> | Lifetime Clicks: <span id="c-total">${total}</span></p>
    <button id="tap" style="padding: 2rem 3rem; font-size: 1.25rem;">CLICK ME!</button>
  `;
  document.getElementById('tap').onclick = () => {
    if (!started) {
      started = true;
      loop = setInterval(() => {
        time--;
        document.getElementById('t').textContent = time;
        if (time <= 0) {
          clearInterval(loop);
          document.getElementById('tap').disabled = true;
          if (clicks > best) {
            best = clicks;
            localStorage.setItem('clicker_best', best);
            document.getElementById('c-best').textContent = best;
          }
          alert('Time up! Total clicks this round: ' + clicks);
        }
      }, 1000);
    }
    if (time > 0) {
      clicks++;
      total++;
      localStorage.setItem('clicker_total', total);
      document.getElementById('clk').textContent = clicks;
      document.getElementById('c-total').textContent = total;
    }
  };
};

window.onload = loadCloudData;
