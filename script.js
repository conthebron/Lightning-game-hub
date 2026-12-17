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

window.launchGame = function(id) {
  const game = (window.appState?.games || []).find(g => g.id === id);
  const stage = document.getElementById('stage');
  if (!game || !stage) return;

  isGameActive = true;
  clearInterval(loop);
  stage.innerHTML = '';

  const bar = document.createElement('div');
  bar.style.marginBottom = '10px';
  const exitBtn = document.createElement('button');
  exitBtn.textContent = 'Exit Game';
  exitBtn.onclick = () => {
    isGameActive = false;
    clearInterval(loop);
    stage.innerHTML = '';
  };
  bar.appendChild(exitBtn);
  stage.appendChild(bar);

  if (game.type === 'iframe' && game.data) {
    const iframe = document.createElement('iframe');
    iframe.src = game.data;
    iframe.className = 'game-frame';
    iframe.style.width = '100%';
    iframe.style.height = '600px';
    iframe.style.border = 'none';
    stage.appendChild(iframe);
    return;
  }

  if (game.type === 'inline-code' && game.data) {
    const iframe = document.createElement('iframe');
    iframe.srcdoc = game.data;
    iframe.className = 'game-frame';
    iframe.style.width = '100%';
    iframe.style.height = '600px';
    iframe.style.border = 'none';
    stage.appendChild(iframe);
    return;
  }

  if (game.fn === 'clicker') {
    let clicks = 0;
    let timeLeft = 10;
    const info = document.createElement('p');
    info.textContent = `Time: ${timeLeft}s | Clicks: ${clicks}`;
    const btn = document.createElement('button');
    btn.textContent = 'CLICK!';
    btn.onclick = () => {
   if (timeLeft <= 0) return;
   clicks++;
   info.textContent = `Time: ${timeLeft}s | Clicks: ${clicks}`;
 };
 stage.append(info, btn);
 loop = setInterval(() => {
   timeLeft--;
   info.textContent = `Time: ${timeLeft}s | Clicks: ${clicks}`;
   if (timeLeft <= 0) clearInterval(loop);
 }, 1000);
