const state = {
  isAdmin: false,
  poll: {
    title: 'โปรแกรมโหวตคะแนน โรงพยาบาลโคกศรีสุพรรณ',
    isClosed: false,
    totalVotes: 0,
    totalVoters: 0,
    candidateCount: 0,
  },
  activeVoterName: '',
  topicsProgress: [],
  activeTopicId: null,
  selectedCandidate: null,
  autocompleteItems: [],
  activeSuggestionIndex: -1,
  voterAutocompleteItems: [],
  voterSuggestionIndex: -1,
};

// Elements
const pollTitleDisplay = document.getElementById('poll-title-display');
const pollStatusBadge = document.getElementById('poll-status-badge');
const pollStatsPill = document.getElementById('poll-stats-pill');

const tabButtons = document.querySelectorAll('.tab-btn[data-tab]');
const tabPanels = document.querySelectorAll('.tab-panel');
const adminOnlyEls = document.querySelectorAll('.admin-only');
const guestOnlyEls = document.querySelectorAll('.guest-only');
const adminLogoutBtn = document.getElementById('admin-logout-btn');
const adminLoginForm = document.getElementById('admin-login-form');
const adminUsernameInput = document.getElementById('admin-username-input');
const adminPasswordInput = document.getElementById('admin-password-input');
const adminLoginError = document.getElementById('admin-login-error');

// Vote tab elements
const voteClosedBanner = document.getElementById('vote-closed-banner');
const voterGateCard = document.getElementById('voter-gate-card');
const voterCheckForm = document.getElementById('voter-check-form');
const voterNameInput = document.getElementById('voter-name-input');
const voterAutocompleteDropdown = document.getElementById('voter-autocomplete-dropdown');
const voterGateError = document.getElementById('voter-gate-error');

const votingCard = document.getElementById('voting-card');
const activeVoterNameEl = document.getElementById('active-voter-name');
const changeVoterBtn = document.getElementById('change-voter-btn');
const voterTopicsWrap = document.getElementById('voter-topics-wrap');
const voterTopicsList = document.getElementById('voter-topics-list');
const activeTopicTitleEl = document.getElementById('active-topic-title');
const activeTopicQuotaEl = document.getElementById('active-topic-quota');
const sessionVoteFeedback = document.getElementById('session-vote-feedback');
const candidateSearchInput = document.getElementById('candidate-search-input');
const autocompleteDropdown = document.getElementById('autocomplete-dropdown');
const selectedCandidateBox = document.getElementById('selected-candidate-box');
const selectedCandidateNameEl = document.getElementById('selected-candidate-name');
const clearSelectionBtn = document.getElementById('clear-selection-btn');
const voteSubmitError = document.getElementById('vote-submit-error');
const submitVoteBtn = document.getElementById('submit-vote-btn');

const voteSuccessCard = document.getElementById('vote-success-card');
const voteSuccessDetail = document.getElementById('vote-success-detail');
const nextVoterBtn = document.getElementById('next-voter-btn');

// Completion Modal elements
const voteCompleteModal = document.getElementById('vote-complete-modal');
const modalCompleteDesc = document.getElementById('modal-complete-desc');
const modalCompleteOkBtn = document.getElementById('modal-complete-ok-btn');

// Not Personnel Modal elements
const notPersonnelModal = document.getElementById('not-personnel-modal');
const modalNotPersonnelOkBtn = document.getElementById('modal-not-personnel-ok-btn');

// Results tab elements
const resultsHeading = document.getElementById('results-heading');
const resultsSubheading = document.getElementById('results-subheading');
const refreshResultsBtn = document.getElementById('refresh-results-btn');
const totalVotesLabel = document.getElementById('total-votes-label');
const topicResultsContainer = document.getElementById('topic-results-container');

// Manage tab elements
const addTopicForm = document.getElementById('add-topic-form');
const newTopicTitleInput = document.getElementById('new-topic-title');
const newTopicMaxVotesInput = document.getElementById('new-topic-max-votes');
const addTopicFeedback = document.getElementById('add-topic-feedback');
const manageTopicsList = document.getElementById('manage-topics-list');
const pollTitleForm = document.getElementById('poll-title-form');
const pollTitleInput = document.getElementById('poll-title-input');
const togglePollBtn = document.getElementById('toggle-poll-btn');
const resetPollBtn = document.getElementById('reset-poll-btn');
const addCandidatesForm = document.getElementById('add-candidates-form');
const addCandidatesTextarea = document.getElementById('add-candidates-textarea');
const addCandidatesFeedback = document.getElementById('add-candidates-feedback');
const dbCandidateCount = document.getElementById('db-candidate-count');
const manageCandidatesList = document.getElementById('manage-candidates-list');
const clearAllCandidatesBtn = document.getElementById('clear-all-candidates-btn');
const votersLogCount = document.getElementById('voters-log-count');
const votersLogList = document.getElementById('voters-log-list');

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function updateAdminUI() {
  adminOnlyEls.forEach((el) => el.classList.toggle('hidden', !state.isAdmin));
  guestOnlyEls.forEach((el) => el.classList.toggle('hidden', state.isAdmin));
}

async function loadAdminSession() {
  try {
    const res = await api('/api/admin/me');
    state.isAdmin = Boolean(res.isAdmin);
  } catch {
    state.isAdmin = false;
  }
  updateAdminUI();
}

function switchTab(tabName) {
  if ((tabName === 'results' || tabName === 'manage') && !state.isAdmin) {
    tabName = 'admin-login';
  }

  tabButtons.forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  tabPanels.forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });

  if (tabName === 'results') {
    loadResults().catch(handleAdminAuthError);
  } else if (tabName === 'manage') {
    loadManageData().catch(handleAdminAuthError);
  } else if (tabName === 'vote') {
    renderVoteTabState();
  } else if (tabName === 'admin-login') {
    adminLoginError.classList.add('hidden');
    adminUsernameInput.focus();
  }
}

function handleAdminAuthError(err) {
  if (err && err.status === 401) {
    state.isAdmin = false;
    updateAdminUI();
    switchTab('admin-login');
  }
}

adminLoginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  adminLoginError.classList.add('hidden');
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        username: adminUsernameInput.value.trim(),
        password: adminPasswordInput.value,
      }),
    });
    state.isAdmin = true;
    adminPasswordInput.value = '';
    updateAdminUI();
    switchTab('results');
  } catch (err) {
    adminLoginError.textContent = err.message;
    adminLoginError.classList.remove('hidden');
  }
});

adminLogoutBtn.addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
  state.isAdmin = false;
  updateAdminUI();
  switchTab('vote');
});

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

async function loadPollState() {
  state.poll = await api('/api/poll');
  pollTitleDisplay.textContent = state.poll.title;
  pollTitleInput.value = state.poll.title;

  if (state.poll.isClosed) {
    pollStatusBadge.textContent = 'ปิดโหวตแล้ว';
    pollStatusBadge.className = 'badge badge-closed';
    togglePollBtn.textContent = 'เปิดโหวตอีกครั้ง';
    togglePollBtn.className = 'btn btn-secondary';
  } else {
    pollStatusBadge.textContent = 'กำลังเปิดโหวต';
    pollStatusBadge.className = 'badge badge-open';
    togglePollBtn.textContent = 'ปิดโหวตและสรุปผลอันดับ 1-4';
    togglePollBtn.className = 'btn btn-danger';
  }

  pollStatsPill.textContent = `โหวตแล้ว ${state.poll.totalVoters} คน`;
  renderVoteTabState();
}

function renderVoteTabState() {
  if (state.poll.isClosed) {
    voteClosedBanner.classList.remove('hidden');
    voterGateCard.classList.add('hidden');
    votingCard.classList.add('hidden');
    voteSuccessCard.classList.add('hidden');
    return;
  }

  voteClosedBanner.classList.add('hidden');
  if (state.activeVoterName) {
    voterGateCard.classList.add('hidden');
    votingCard.classList.remove('hidden');
    voteSuccessCard.classList.add('hidden');
    activeVoterNameEl.textContent = state.activeVoterName;
  } else if (!voteSuccessCard.classList.contains('hidden')) {
    voterGateCard.classList.add('hidden');
    votingCard.classList.add('hidden');
  } else {
    voterGateCard.classList.remove('hidden');
    votingCard.classList.add('hidden');
  }
}

function resetVoterSession() {
  state.activeVoterName = '';
  state.selectedCandidate = null;
  state.autocompleteItems = [];
  state.activeSuggestionIndex = -1;
  voterNameInput.value = '';
  candidateSearchInput.value = '';
  voterAutocompleteDropdown.classList.add('hidden');
  autocompleteDropdown.classList.add('hidden');
  selectedCandidateBox.classList.add('hidden');
  submitVoteBtn.disabled = true;
  voterGateError.classList.add('hidden');
  voteSubmitError.classList.add('hidden');
  sessionVoteFeedback.classList.add('hidden');
  voteSuccessCard.classList.add('hidden');
  state.topicsProgress = [];
  state.activeTopicId = null;
  renderVoteTabState();
}

function renderVoterTopics() {
  const list = state.topicsProgress || [];
  if (list.length === 0) {
    voterTopicsWrap.classList.add('hidden');
    return;
  }

  voterTopicsWrap.classList.toggle('hidden', list.length <= 1);
  voterTopicsList.innerHTML = list
    .map((t) => {
      const isActive = t.id === state.activeTopicId;
      const isDone = t.remainingVotes === 0;
      return `
        <button type="button"
          class="topic-pill-btn ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}"
          data-topic-id="${t.id}">
          <span>${escapeHtml(t.title)}</span>
          <span class="topic-pill-count">${t.usedVotes}/${t.maxVotes}${isDone ? ' ✓' : ''}</span>
        </button>
      `;
    })
    .join('');

  const active = list.find((t) => t.id === state.activeTopicId) || list[0];
  if (active) {
    state.activeTopicId = active.id;
    activeTopicTitleEl.textContent = active.title;
    activeTopicQuotaEl.textContent = `โหวตแล้ว ${active.usedVotes} / ${active.maxVotes} ครั้ง (เหลือ ${active.remainingVotes} ครั้ง)`;
  }
}

voterTopicsList.addEventListener('click', (e) => {
  const btn = e.target.closest('.topic-pill-btn');
  if (!btn) return;
  const id = Number(btn.dataset.topicId);
  const target = state.topicsProgress.find((t) => t.id === id);
  if (!target) return;
  state.activeTopicId = id;
  voteSubmitError.classList.add('hidden');
  renderVoterTopics();
  candidateSearchInput.focus();
});

// Voter Name Autocomplete from DB
let voterSearchDebounce = null;

async function fetchVoterSuggestions(query) {
  const data = await api(`/api/candidates?q=${encodeURIComponent(query)}`);
  state.voterAutocompleteItems = data.candidates || [];
  state.voterSuggestionIndex = state.voterAutocompleteItems.length > 0 ? 0 : -1;
  renderVoterAutocompleteDropdown();
}

function renderVoterAutocompleteDropdown() {
  const items = state.voterAutocompleteItems;
  if (!items || items.length === 0) {
    voterAutocompleteDropdown.innerHTML =
      '<li class="autocomplete-empty">ไม่พบรายชื่อที่ตรงกันในฐานข้อมูล</li>';
    voterAutocompleteDropdown.classList.remove('hidden');
    return;
  }

  voterAutocompleteDropdown.innerHTML = items
    .map(
      (item, idx) => `
      <li class="autocomplete-item ${idx === state.voterSuggestionIndex ? 'active' : ''}"
          data-name="${escapeHtml(item.name)}" role="option" aria-selected="${idx === state.voterSuggestionIndex}">
        <span>${escapeHtml(item.name)}</span>
      </li>
    `
    )
    .join('');

  voterAutocompleteDropdown.classList.remove('hidden');
}

function selectVoterName(name) {
  voterNameInput.value = name;
  voterAutocompleteDropdown.classList.add('hidden');
  voterGateError.classList.add('hidden');
}

voterNameInput.addEventListener('input', () => {
  const q = voterNameInput.value.trim();
  clearTimeout(voterSearchDebounce);
  if (!q) {
    state.voterAutocompleteItems = [];
    voterAutocompleteDropdown.classList.add('hidden');
    return;
  }
  voterSearchDebounce = setTimeout(() => {
    fetchVoterSuggestions(q).catch(() => {});
  }, 80);
});

voterNameInput.addEventListener('focus', () => {
  const q = voterNameInput.value.trim();
  if (!q) {
    voterAutocompleteDropdown.classList.add('hidden');
    return;
  }
  fetchVoterSuggestions(q).catch(() => {});
});

voterNameInput.addEventListener('keydown', (e) => {
  if (voterAutocompleteDropdown.classList.contains('hidden')) return;
  const count = state.voterAutocompleteItems.length;
  if (count === 0) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    state.voterSuggestionIndex = (state.voterSuggestionIndex + 1) % count;
    renderVoterAutocompleteDropdown();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    state.voterSuggestionIndex = (state.voterSuggestionIndex - 1 + count) % count;
    renderVoterAutocompleteDropdown();
  } else if (e.key === 'Enter') {
    const chosen = state.voterAutocompleteItems[state.voterSuggestionIndex];
    if (chosen) {
      e.preventDefault();
      selectVoterName(chosen.name);
    }
  } else if (e.key === 'Escape') {
    voterAutocompleteDropdown.classList.add('hidden');
  }
});

voterAutocompleteDropdown.addEventListener('mousedown', (e) => {
  const li = e.target.closest('.autocomplete-item');
  if (!li) return;
  selectVoterName(li.dataset.name || '');
});

// Step 1: Check voter eligibility
voterCheckForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  voterAutocompleteDropdown.classList.add('hidden');
  voterGateError.classList.add('hidden');
  const voterName = voterNameInput.value.trim();
  if (!voterName) return;

  try {
    const result = await api('/api/voter/check', {
      method: 'POST',
      body: JSON.stringify({ voterName }),
    });

    if (result.pollClosed) {
      await loadPollState();
      return;
    }

    if (!result.allowed) {
      if (result.notPersonnel) {
        notPersonnelModal.classList.remove('hidden');
        modalNotPersonnelOkBtn.focus();
        return;
      }
      voterGateError.textContent = result.message || 'ไม่สามารถเข้าโหวตได้';
      voterGateError.classList.remove('hidden');
      return;
    }

    state.activeVoterName = result.voterName;
    state.topicsProgress = result.topicsProgress || [];
    const firstAvailable = state.topicsProgress.find((t) => t.remainingVotes > 0) || state.topicsProgress[0];
    state.activeTopicId = firstAvailable ? firstAvailable.id : null;
    state.selectedCandidate = null;
    candidateSearchInput.value = '';
    selectedCandidateBox.classList.add('hidden');
    sessionVoteFeedback.classList.add('hidden');
    submitVoteBtn.disabled = true;
    renderVoterTopics();
    renderVoteTabState();
    candidateSearchInput.focus();
  } catch (err) {
    voterGateError.textContent = err.message;
    voterGateError.classList.remove('hidden');
  }
});

changeVoterBtn.addEventListener('click', () => {
  resetVoterSession();
  voterNameInput.focus();
});

// Step 2: Live autocomplete search from database
let searchDebounce = null;

async function fetchSuggestions(query) {
  const data = await api(`/api/candidates?q=${encodeURIComponent(query)}`);
  state.autocompleteItems = data.candidates || [];
  state.activeSuggestionIndex = state.autocompleteItems.length > 0 ? 0 : -1;
  renderAutocompleteDropdown();
}

function renderAutocompleteDropdown() {
  const items = state.autocompleteItems;
  if (!items || items.length === 0) {
    autocompleteDropdown.innerHTML =
      '<li class="autocomplete-empty">ไม่พบรายชื่อที่ตรงกันในฐานข้อมูล</li>';
    autocompleteDropdown.classList.remove('hidden');
    return;
  }

  autocompleteDropdown.innerHTML = items
    .map(
      (item, idx) => `
      <li class="autocomplete-item ${idx === state.activeSuggestionIndex ? 'active' : ''}"
          data-id="${item.id}" role="option" aria-selected="${idx === state.activeSuggestionIndex}">
        <span>${escapeHtml(item.name)}</span>
      </li>
    `
    )
    .join('');

  autocompleteDropdown.classList.remove('hidden');
}

function selectCandidate(candidate) {
  state.selectedCandidate = candidate;
  candidateSearchInput.value = candidate.name;
  selectedCandidateNameEl.textContent = candidate.name;
  selectedCandidateBox.classList.remove('hidden');
  autocompleteDropdown.classList.add('hidden');
  voteSubmitError.classList.add('hidden');
  submitVoteBtn.disabled = false;
}

candidateSearchInput.addEventListener('input', () => {
  const q = candidateSearchInput.value.trim();
  if (state.selectedCandidate && q !== state.selectedCandidate.name) {
    state.selectedCandidate = null;
    selectedCandidateBox.classList.add('hidden');
    submitVoteBtn.disabled = true;
  }

  clearTimeout(searchDebounce);
  if (!q) {
    state.autocompleteItems = [];
    autocompleteDropdown.classList.add('hidden');
    return;
  }
  searchDebounce = setTimeout(() => {
    fetchSuggestions(q).catch(() => {});
  }, 80);
});

candidateSearchInput.addEventListener('focus', () => {
  const q = candidateSearchInput.value.trim();
  if (!q) {
    autocompleteDropdown.classList.add('hidden');
    return;
  }
  fetchSuggestions(q).catch(() => {});
});

candidateSearchInput.addEventListener('keydown', (e) => {
  if (autocompleteDropdown.classList.contains('hidden')) return;
  const count = state.autocompleteItems.length;
  if (count === 0) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    state.activeSuggestionIndex = (state.activeSuggestionIndex + 1) % count;
    renderAutocompleteDropdown();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    state.activeSuggestionIndex = (state.activeSuggestionIndex - 1 + count) % count;
    renderAutocompleteDropdown();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const chosen = state.autocompleteItems[state.activeSuggestionIndex];
    if (chosen) selectCandidate(chosen);
  } else if (e.key === 'Escape') {
    autocompleteDropdown.classList.add('hidden');
  }
});

autocompleteDropdown.addEventListener('mousedown', (e) => {
  const li = e.target.closest('.autocomplete-item');
  if (!li) return;
  const id = Number(li.dataset.id);
  const chosen = state.autocompleteItems.find((c) => c.id === id);
  if (chosen) selectCandidate(chosen);
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.voter-autocomplete-wrap')) {
    voterAutocompleteDropdown.classList.add('hidden');
  }
  if (!e.target.closest('.autocomplete-wrap') || e.target.closest('.voter-autocomplete-wrap')) {
    if (!e.target.closest('#candidate-search-input') && !e.target.closest('#autocomplete-dropdown')) {
      autocompleteDropdown.classList.add('hidden');
    }
  }
});

clearSelectionBtn.addEventListener('click', () => {
  state.selectedCandidate = null;
  candidateSearchInput.value = '';
  selectedCandidateBox.classList.add('hidden');
  submitVoteBtn.disabled = true;
  candidateSearchInput.focus();
});

// Submit Vote
submitVoteBtn.addEventListener('click', async () => {
  if (!state.activeVoterName || !state.selectedCandidate || !state.activeTopicId) return;
  voteSubmitError.classList.add('hidden');
  submitVoteBtn.disabled = true;

  try {
    const result = await api('/api/vote', {
      method: 'POST',
      body: JSON.stringify({
        voterName: state.activeVoterName,
        topicId: state.activeTopicId,
        candidateId: state.selectedCandidate.id,
      }),
    });

    const votedForName = result.candidate.name;
    const usedVoterName = result.voterName;
    state.topicsProgress = result.topicsProgress || [];
    state.selectedCandidate = null;
    candidateSearchInput.value = '';
    selectedCandidateBox.classList.add('hidden');

    const anyRemaining = state.topicsProgress.some((t) => t.remainingVotes > 0);
    if (anyRemaining) {
      const currentTopic = state.topicsProgress.find((t) => t.id === state.activeTopicId);
      if (!currentTopic || currentTopic.remainingVotes === 0) {
        const nextTopic = state.topicsProgress.find((t) => t.remainingVotes > 0);
        if (nextTopic) state.activeTopicId = nextTopic.id;
      }
      renderVoterTopics();
      sessionVoteFeedback.textContent = `โหวตให้ "${votedForName}" ในหัวข้อ "${result.topicTitle}" เรียบร้อยแล้ว (${result.usedVotes}/${result.maxVotes} ครั้ง)`;
      sessionVoteFeedback.classList.remove('hidden');
      candidateSearchInput.focus();
    } else {
      state.activeVoterName = '';
      votingCard.classList.add('hidden');
      modalCompleteDesc.textContent = `ผู้โหวต "${usedVoterName}" ได้ใช้สิทธิ์โหวตครบทุกหัวข้อเรียบร้อยแล้ว`;
      voteCompleteModal.classList.remove('hidden');
      modalCompleteOkBtn.focus();
    }

    await loadPollState();
  } catch (err) {
    voteSubmitError.textContent = err.message;
    voteSubmitError.classList.remove('hidden');
    submitVoteBtn.disabled = false;
  }
});

nextVoterBtn.addEventListener('click', () => {
  resetVoterSession();
  voterNameInput.focus();
});

function closeCompleteModalAndReset() {
  voteCompleteModal.classList.add('hidden');
  resetVoterSession();
  voterNameInput.focus();
}

modalCompleteOkBtn.addEventListener('click', closeCompleteModalAndReset);

voteCompleteModal.addEventListener('click', (e) => {
  if (e.target === voteCompleteModal) {
    closeCompleteModalAndReset();
  }
});

function closeNotPersonnelModal() {
  notPersonnelModal.classList.add('hidden');
  voterNameInput.focus();
}

modalNotPersonnelOkBtn.addEventListener('click', closeNotPersonnelModal);

notPersonnelModal.addEventListener('click', (e) => {
  if (e.target === notPersonnelModal) {
    closeNotPersonnelModal();
  }
});

// Results Tab
async function loadResults() {
  const data = await api('/api/results');
  state.poll = data.poll;

  if (data.poll.isClosed) {
    resultsHeading.textContent = 'สรุปผลโหวตอย่างเป็นทางการ (ปิดโหวตแล้ว)';
    resultsSubheading.textContent = 'จัดลำดับผู้ที่ได้คะแนนสะสมสูงสุด ลำดับที่ 1 - 2 - 3 - 4 แยกตามหัวเรื่อง';
  } else {
    resultsHeading.textContent = 'คะแนนสะสมล่าสุด (กำลังเปิดโหวต)';
    resultsSubheading.textContent = 'ผลอย่างเป็นทางการจะสรุปเมื่อกด "ปิดโหวต" ในแท็บจัดการรายชื่อ';
  }

  totalVotesLabel.textContent = `รวมทั้งหมด ${data.poll.totalVotes} คะแนน`;

  const medals = ['🥇 ลำดับที่ 1', '🥈 ลำดับที่ 2', '🥉 ลำดับที่ 3', '🏅 ลำดับที่ 4'];
  const topicResults = data.topicResults || [];

  if (topicResults.length === 0) {
    topicResultsContainer.innerHTML = '<div class="card muted">ยังไม่มีหัวเรื่องที่โหวต</div>';
    return;
  }

  topicResultsContainer.innerHTML = topicResults
    .map((tr, topicIdx) => {
      const top4Html = tr.top4.length === 0
        ? '<div class="muted" style="grid-column: 1 / -1; padding: 10px 0;">ยังไม่มีผู้ได้รับคะแนนโหวตในหัวข้อนี้</div>'
        : tr.top4
            .map(
              (item, idx) => `
              <div class="podium-card rank-${idx + 1}">
                <div class="podium-rank">${medals[idx] || `ลำดับที่ ${idx + 1}`}</div>
                <div class="podium-name">${escapeHtml(item.name)}</div>
                <div class="podium-score">${item.votesCount} <span>คะแนน (${item.percentage}%)</span></div>
              </div>
            `
            )
            .join('');

      const maxScore = tr.rankings.length > 0 ? Math.max(...tr.rankings.map((r) => r.votesCount), 1) : 1;
      const rankingsHtml = tr.rankings.length === 0
        ? '<p class="muted">ยังไม่มีรายชื่อที่ได้รับผลโหวต</p>'
        : tr.rankings
            .map((item) => {
              const widthPct = Math.round((item.votesCount / maxScore) * 100);
              return `
                <div class="ranking-row">
                  <div class="rank-num">${item.rank}</div>
                  <div class="rank-info">
                    <div class="rank-name">${escapeHtml(item.name)}</div>
                    <div class="progress-track">
                      <div class="progress-fill" style="width: ${item.votesCount > 0 ? widthPct : 0}%"></div>
                    </div>
                  </div>
                  <div class="rank-score">
                    ${item.votesCount} คะแนน
                    <small>${item.percentage}%</small>
                  </div>
                </div>
              `;
            })
            .join('');

      return `
        <div class="card">
          <div class="card-header-inline">
            <div>
              <span class="step-tag">หัวข้อที่ ${topicIdx + 1}</span>
              <h3>${escapeHtml(tr.topic.title)}</h3>
              <p class="muted">โหวตได้ ${tr.topic.maxVotes} ครั้ง/คน • รวม ${tr.topic.totalVotes} คะแนน</p>
            </div>
          </div>
          <div class="top4-grid">${top4Html}</div>
          <div class="section-title" style="margin-top: 8px;">
            <h4>ลำดับคะแนนที่ได้รับโหวต (อันดับ 1 - 10)</h4>
          </div>
          <div class="rankings-list">${rankingsHtml}</div>
        </div>
      `;
    })
    .join('');
}

refreshResultsBtn.addEventListener('click', () => {
  loadResults().catch(() => {});
});

// Manage Tab
async function loadManageData() {
  await loadPollState();
  const [candData, voterData] = await Promise.all([
    api('/api/candidates'),
    api('/api/voters'),
  ]);

  const topics = state.poll.topics || [];
  if (topics.length === 0) {
    manageTopicsList.innerHTML = '<p class="muted">ยังไม่มีหัวเรื่องที่โหวต กรุณาเพิ่มด้านบน</p>';
  } else {
    manageTopicsList.innerHTML = topics
      .map(
        (t) => `
        <div class="topic-manage-row" data-topic-id="${t.id}">
          <input type="text" class="topic-edit-title" value="${escapeHtml(t.title)}" />
          <div class="topic-count-field">
            <input type="number" class="topic-edit-max" min="1" max="100" value="${t.maxVotes}" />
            <span>ครั้ง</span>
          </div>
          <button type="button" class="btn btn-secondary btn-sm save-topic-btn">บันทึก</button>
          <button type="button" class="btn btn-ghost btn-sm text-danger delete-topic-btn">ลบ</button>
        </div>
      `
      )
      .join('');
  }

  const candidates = candData.candidates || [];
  dbCandidateCount.textContent = candidates.length;

  if (candidates.length === 0) {
    manageCandidatesList.innerHTML = '<p class="muted">ยังไม่มีรายชื่อในฐานข้อมูล กรุณาเพิ่มรายชื่อด้านบน</p>';
  } else {
    manageCandidatesList.innerHTML = candidates
      .map(
        (c) => `
        <div class="db-item">
          <strong>${escapeHtml(c.name)}</strong>
          <div class="db-item-meta">
            <span class="score-pill">${c.votes_count} คะแนน</span>
            <button type="button" class="btn btn-ghost btn-sm text-danger delete-candidate-btn" data-id="${c.id}">
              ลบ
            </button>
          </div>
        </div>
      `
      )
      .join('');
  }

  const voters = voterData.voters || [];
  votersLogCount.textContent = voters.length;
  if (voters.length === 0) {
    votersLogList.innerHTML = '<p class="muted">ยังไม่มีผู้โหวต</p>';
  } else {
    votersLogList.innerHTML = voters
      .map(
        (v) => `
        <div class="voter-item">
          <span>${escapeHtml(v.display_name)} <small class="muted">(ใช้สิทธิ์ ${v.votes_used} ครั้ง)</small></span>
          <span class="muted">${escapeHtml(v.voted_at)}</span>
        </div>
      `
      )
      .join('');
  }
}

addTopicForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  addTopicFeedback.classList.add('hidden');
  const title = newTopicTitleInput.value.trim();
  const maxVotes = Number(newTopicMaxVotesInput.value);
  if (!title) return;

  try {
    await api('/api/topics', {
      method: 'POST',
      body: JSON.stringify({ title, maxVotes }),
    });
    newTopicTitleInput.value = '';
    addTopicFeedback.textContent = `เพิ่มหัวเรื่อง "${title}" (${maxVotes} โหวต/คน) เรียบร้อยแล้ว`;
    addTopicFeedback.className = 'alert alert-success';
    addTopicFeedback.classList.remove('hidden');
    await loadManageData();
  } catch (err) {
    addTopicFeedback.textContent = err.message;
    addTopicFeedback.className = 'alert alert-error';
    addTopicFeedback.classList.remove('hidden');
  }
});

manageTopicsList.addEventListener('click', async (e) => {
  const row = e.target.closest('.topic-manage-row');
  if (!row) return;
  const id = Number(row.dataset.topicId);

  if (e.target.closest('.save-topic-btn')) {
    const title = row.querySelector('.topic-edit-title').value.trim();
    const maxVotes = Number(row.querySelector('.topic-edit-max').value);
    await api(`/api/topics/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ title, maxVotes }),
    });
    await loadManageData();
  } else if (e.target.closest('.delete-topic-btn')) {
    if (!confirm('ต้องการลบหัวเรื่องนี้ใช่หรือไม่? (คะแนนโหวตในหัวเรื่องนี้จะถูกลบด้วย)')) return;
    await api(`/api/topics/${id}`, { method: 'DELETE' });
    await loadManageData();
  }
});

pollTitleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = pollTitleInput.value.trim();
  if (!title) return;
  await api('/api/poll', {
    method: 'PUT',
    body: JSON.stringify({ title }),
  });
  await loadPollState();
});

togglePollBtn.addEventListener('click', async () => {
  const nextClosed = !state.poll.isClosed;
  await api('/api/poll', {
    method: 'PUT',
    body: JSON.stringify({ isClosed: nextClosed }),
  });
  await loadPollState();
  if (nextClosed) {
    switchTab('results');
  }
});

resetPollBtn.addEventListener('click', async () => {
  if (!confirm('ต้องการล้างคะแนนทั้งหมดและรายชื่อผู้โหวตเพื่อเริ่มโหวตรอบใหม่ใช่หรือไม่?')) {
    return;
  }
  await api('/api/poll/reset', { method: 'POST' });
  resetVoterSession();
  await loadManageData();
});

addCandidatesForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  addCandidatesFeedback.classList.add('hidden');
  const lines = addCandidatesTextarea.value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (lines.length === 0) return;

  try {
    const res = await api('/api/candidates', {
      method: 'POST',
      body: JSON.stringify({ names: lines }),
    });
    addCandidatesTextarea.value = '';
    addCandidatesFeedback.textContent = `เพิ่มรายชื่อสำเร็จ ${res.added} รายชื่อ` +
      (res.skipped > 0 ? ` (ข้ามชื่อซ้ำ ${res.skipped} รายชื่อ)` : '');
    addCandidatesFeedback.className = 'alert alert-success';
    addCandidatesFeedback.classList.remove('hidden');
    await loadManageData();
  } catch (err) {
    addCandidatesFeedback.textContent = err.message;
    addCandidatesFeedback.className = 'alert alert-error';
    addCandidatesFeedback.classList.remove('hidden');
  }
});

manageCandidatesList.addEventListener('click', async (e) => {
  const btn = e.target.closest('.delete-candidate-btn');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  await api(`/api/candidates/${id}`, { method: 'DELETE' });
  await loadManageData();
});

clearAllCandidatesBtn.addEventListener('click', async () => {
  if (!confirm('ต้องการลบรายชื่อทั้งหมดออกจากฐานข้อมูลใช่หรือไม่?')) {
    return;
  }
  await api('/api/candidates', { method: 'DELETE' });
  await loadManageData();
});

// Initial load
Promise.all([loadAdminSession(), loadPollState()]).catch((err) => {
  console.error('Failed to load initial poll state:', err);
});
