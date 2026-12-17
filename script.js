import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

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
let auth = null;
try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  auth = getAuth(app);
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
    } else if (auth?.currentUser) {
      await setDoc(configRef, defaultConfig);
    }

    // 2. Load individual game documents from 'games' collection
    const gamesSnap = await getDocs(collection(db, "games"));
    let cloudGames = [];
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

window.renderAll = renderAll;

function renderAll() {
  const state = window.appState || { games: [], categories: ['All'] };
  const games = Array.isArray(state.games) ? state.games : [];

  const searchVal = (document.getElementById('search-input')?.value || '').trim().toLowerCase();
  const sortVal = document.getElementById('sort-select')?.value || 'default';

  let filtered = games.filter((g) => {
    if (!g || !g.title) return false;
    const matchesSearch = !searchVal || g.title.toLowerCase().includes(searchVal);
    const matchesCat =
      !window.activeCategory ||
      window.activeCategory === 'All' ||
      (g.category || 'Arcade') === window.activeCategory;
    return matchesSearch && matchesCat;
  });

  if (sortVal === 'az') {
    filtered.sort((a, b) => a.title.localeCompare(b.title));
  } else if (sortVal === 'za') {
    filtered.sort((a, b) => b.title.localeCompare(a.title));
  }

  // Update count display
  const countEl = document.getElementById('game-count') || document.getElementById('games-count');
  if (countEl) countEl.textContent = `(${filtered.length})`;

  // Render category dropdown/bar if present
  const catSelect = document.getElementById('g-cat');
  if (catSelect && Array.isArray(state.categories)) {
    const prev = catSelect.value;
    catSelect.innerHTML = '';
    state.categories.filter(c => c !== 'All').forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      catSelect.appendChild(opt);
    });
    if (prev) catSelect.value = prev;
  }

  // Render game grid
  const grid = document.getElementById('game-grid') || document.getElementById('games-grid') || document.getElementById('stage');
  if (grid) {
    grid.innerHTML = '';
    if (grid.id === 'game-grid') {
      grid.style.display = window.sectionExpanded ? 'grid' : 'none';
    }
    for (const game of filtered) {
      const card = document.createElement('div');
      card.className = 'game-card';

      const title = document.createElement('div');
      title.className = 'game-title';
      title.textContent = game.title;
      card.appendChild(title);

      if (window.currentUser) {
        const actions = document.createElement('div');
        actions.className = 'card-actions';

        const editBtn = document.createElement('button');
        editBtn.textContent = 'Edit';
        editBtn.onclick = (e) => window.editGame(game.id, e);

        const delBtn = document.createElement('button');
        delBtn.textContent = 'Delete';
        delBtn.onclick = (e) => window.deleteGame(game.id, e);

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);
      }

      card.onclick = () => {
        if (typeof window.launchGame === 'function') {
          window.launchGame(game.id);
        } else if (game.type === 'iframe' && game.data) {
          window.open(game.data, '_blank');
        }
      };

      grid.appendChild(card);
    }
  }

  // Show/hide editor panel based on login state
  const editorPanel = document.getElementById('editor-panel');
  if (editorPanel) {
    editorPanel.style.display = window.currentUser && window.editorPanelVisible ? 'block' : 'none';
  }
}

window.deleteGame = async function(id, e) {
  if (e) e.stopPropagation();
  if (!confirm('Delete this game from cloud?')) return;
  if (db) {
    try {
      await deleteDoc(doc(db, "games", id));
    } catch (err) {
      alert("⚠️ Delete Failed: " + err.message);
      return;
    }
  }
  window.appState.games = window.appState.games.filter(g => g.id !== id);
  renderAll();
};

// Kick off cloud load immediately when the ES module runs
loadCloudData();
