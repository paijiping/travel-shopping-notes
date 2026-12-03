const Shopping = {
  isComplete(item) {
    return Number(item.bought) >= Number(item.target);
  },

  comparison(taiwanPrice, japanPrice, rate) {
    if (taiwanPrice === '' || japanPrice === '' || !rate) return null;
    const decimal = value => {
      const [mantissa, exponent = '0'] = String(value).toLowerCase().split('e');
      const [whole, fraction = ''] = mantissa.split('.');
      let digits = BigInt(`${whole}${fraction}`);
      let scale = fraction.length - Number(exponent);
      if (scale < 0) { digits *= 10n ** BigInt(-scale); scale = 0; }
      return { digits, scale };
    };
    const cents = (digits, scale) => {
      if (scale <= 2) return digits * 10n ** BigInt(2 - scale);
      const divisor = 10n ** BigInt(scale - 2);
      return (digits + divisor / 2n) / divisor;
    };
    const taiwan = decimal(taiwanPrice);
    const japan = decimal(japanPrice);
    const exchange = decimal(rate);
    const convertedCents = cents(japan.digits * exchange.digits, japan.scale + exchange.scale);
    const taiwanCents = cents(taiwan.digits, taiwan.scale);
    return { converted: Number(convertedCents) / 100, difference: Number(taiwanCents - convertedCents) / 100 };
  }
};

if (typeof module !== 'undefined') module.exports = Shopping;

if (typeof document !== 'undefined') {
  const storageKey = 'travel-shopping-notes-v1';
  const defaultCategories = ['藥品', '美妝保養', '食品', '生活用品', '服飾', '其他'];
  const defaultStores = ['藥妝店', '超市', '便利商店', '百貨公司', '專賣店', '其他'];
  let state = { items: [], rate: null, rateMode: 'auto', categories: defaultCategories, stores: defaultStores };
  let editingId = null;
  let statusFilter = 'all';
  let toastTimer;
  let draftImage = '';
  let imageRequest = 0;
  const element = id => document.getElementById(id);
  const itemForm = element('item-form');
  const rateForm = element('rate-form');
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const money = value => Number(value).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
  const icons = () => { if (window.lucide) window.lucide.createIcons(); };

  function notify(message) {
    const toast = element('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); return true; }
    catch { notify('儲存空間不足或無法使用，請移除截圖或檢查瀏覽器設定'); return false; }
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (saved && Array.isArray(saved.items)) state = { ...state, ...saved };
    } catch { notify('無法讀取儲存的資料'); }
  }

  function options() {
    for (const [filterId, listId, values, placeholder] of [
      ['category-filter', 'categories', state.categories, '所有分類'],
      ['store-filter', 'stores', state.stores, '所有店家']
    ]) {
      const filter = element(filterId);
      const selected = filter.value;
      filter.innerHTML = `<option value="">${placeholder}</option>` + values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');
      filter.value = selected;
      element(listId).innerHTML = values.map(value => `<option value="${escapeHtml(value)}"></option>`).join('');
    }
  }

  function renderRate() {
    const rate = state.rate;
    element('rate-value').textContent = rate ? `¥1 = NT$${rate.value}` : '尚未設定';
    const info = rate ? `${state.rateMode === 'manual' ? '手動設定' : rate.cached ? '上次取得' : '自動匯率'} · ${rate.source} · ${new Date(rate.updatedAt).toLocaleString('zh-TW')}` : '無法取得匯率，請手動設定';
    element('rate-status').textContent = info;
    element('rate-dialog-status').textContent = info;
  }

  function render() {
    options();
    renderRate();
    const done = state.items.filter(Shopping.isComplete).length;
    const pending = state.items.length - done;
    element('done-count').textContent = done;
    element('total-count').textContent = state.items.length;
    element('remaining-count').textContent = `待購 ${pending} 項`;
    element('progress-bar').style.width = `${state.items.length ? done / state.items.length * 100 : 0}%`;
    element('progress-label').textContent = state.items.length ? `已完成 ${done} 項商品` : '開始建立你的購物清單';
    element('list-count').textContent = state.items.length;
    element('tab-all').textContent = state.items.length;
    element('tab-pending').textContent = pending;
    element('tab-done').textContent = done;
    const query = element('search').value.trim().toLocaleLowerCase();
    const category = element('category-filter').value;
    const store = element('store-filter').value;
    const visible = state.items.filter(item => item.name.toLocaleLowerCase().includes(query) && (!category || item.category === category) && (!store || item.store === store) && (statusFilter === 'all' || (statusFilter === 'done') === Shopping.isComplete(item))).sort((first, second) => Number(Shopping.isComplete(first)) - Number(Shopping.isComplete(second)));
    element('item-list').innerHTML = visible.map(item => {
      const complete = Shopping.isComplete(item);
      const comparison = Shopping.comparison(item.taiwanPrice, item.japanPrice, state.rate?.value);
      let comparisonText = '';
      if (comparison) {
        const difference = comparison.difference;
        comparisonText = `<span class="saving">${difference > 0 ? `日本便宜 NT$${money(difference)}` : difference < 0 ? `台灣便宜 NT$${money(Math.abs(difference))}` : '兩地價格相同'}</span>`;
      }
      return `<article class="item-card ${complete ? 'complete' : ''}"><div class="item-top"><button class="check-button ${complete ? 'done' : ''}" data-action="toggle" data-id="${escapeHtml(item.id)}" aria-label="${complete ? '標記為未購買' : '標記為已完成'}" title="${complete ? '標記為未購買' : '標記為已完成'}">${complete ? '<i data-lucide="check">✓</i>' : ''}</button>${item.image ? `<button class="item-image" data-action="image" data-id="${escapeHtml(item.id)}" aria-label="查看 ${escapeHtml(item.name)} 的截圖" title="查看截圖"><img src="${escapeHtml(item.image)}" alt=""></button>` : ''}<div class="item-content"><div class="item-title"><h3>${escapeHtml(item.name)}</h3>${item.category ? `<span class="tag">${escapeHtml(item.category)}</span>` : ''}${item.store ? `<span class="tag store">${escapeHtml(item.store)}</span>` : ''}</div><div class="item-meta"><span>台灣 <strong>${item.taiwanPrice === '' ? '—' : `NT$${money(item.taiwanPrice)}`}</strong></span><span>日本 <strong>${item.japanPrice === '' ? '—' : `¥${money(item.japanPrice)}`}</strong></span>${comparison ? `<span>約 <strong>NT$${money(comparison.converted)}</strong></span>` : ''}${comparisonText}</div>${item.note ? `<p class="item-note">${escapeHtml(item.note)}</p>` : ''}</div><button class="icon-button" data-action="edit" data-id="${escapeHtml(item.id)}" aria-label="編輯 ${escapeHtml(item.name)}" title="編輯商品"><i data-lucide="ellipsis">⋯</i></button></div><div class="item-bottom"><span>購買進度 <strong>${item.bought} / ${item.target}</strong>${item.actualPrice !== '' ? `　·　實付 ¥${money(item.actualPrice)}` : ''}</span><button class="record-button" data-action="edit" data-id="${escapeHtml(item.id)}">記錄購買 →</button></div></article>`;
    }).join('');
    const empty = element('empty-state');
    empty.hidden = visible.length > 0;
    element('empty-title').textContent = state.items.length ? '找不到符合的商品' : '你的清單還是空的';
    element('empty-description').textContent = state.items.length ? '試試其他搜尋條件或篩選。' : '先把想買的東西記下來吧。';
    element('empty-add').hidden = state.items.length > 0;
    icons();
  }

  function openItem(item = null) {
    imageRequest++;
    editingId = item?.id ?? null;
    itemForm.reset();
    itemForm.querySelector('[type="submit"]').disabled = false;
    draftImage = item?.image || '';
    renderImagePreview();
    element('form-title').textContent = item ? '編輯商品' : '新增商品';
    element('delete-button').hidden = !item;
    if (item) for (const key of ['name', 'category', 'store', 'taiwanPrice', 'japanPrice', 'target', 'bought', 'actualPrice', 'note']) itemForm.elements[key].value = item[key];
    element('item-dialog').showModal();
  }

  function renderImagePreview() {
    const preview = element('image-preview');
    preview.hidden = !draftImage;
    if (draftImage) preview.src = draftImage; else preview.removeAttribute('src');
    element('remove-image').hidden = !draftImage;
  }

  element('item-image').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    const request = ++imageRequest;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      event.target.value = '';
      itemForm.querySelector('[type="submit"]').disabled = false;
      notify('請選擇 10 MB 以下的 JPG、PNG 或 WebP 圖片');
      return;
    }
    const submit = itemForm.querySelector('[type="submit"]');
    submit.disabled = true;
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (request !== imageRequest) return;
      const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      draftImage = canvas.toDataURL('image/jpeg', 0.75);
      renderImagePreview();
    } catch { if (request === imageRequest) notify('無法讀取圖片，請重新選擇'); }
    finally {
      URL.revokeObjectURL(url);
      if (request === imageRequest) { submit.disabled = false; event.target.value = ''; }
    }
  });
  element('remove-image').addEventListener('click', () => {
    imageRequest++;
    itemForm.querySelector('[type="submit"]').disabled = false;
    element('item-image').value = '';
    draftImage = '';
    renderImagePreview();
  });

  async function fetchRate() {
    if (state.rateMode !== 'auto') return;
    element('rate-status').textContent = '正在取得最新匯率';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('https://open.er-api.com/v6/latest/JPY', { signal: controller.signal });
      if (!response.ok) throw new Error('匯率服務無法使用');
      const data = await response.json();
      if (data.result !== 'success' || !Number.isFinite(data.rates?.TWD) || data.rates.TWD <= 0) throw new Error('匯率資料無效');
      if (state.rateMode !== 'auto') return;
      state.rate = { value: data.rates.TWD, source: 'ExchangeRate-API', updatedAt: data.time_last_update_utc || new Date().toISOString(), cached: false };
      state.lastAutoRate = { ...state.rate };
      save();
    } catch {
      if (state.rateMode !== 'auto') return;
      if (state.rate) state.rate.cached = true;
      notify('無法更新匯率，可使用上次匯率或手動設定');
    } finally {
      clearTimeout(timeout);
      render();
    }
  }

  element('add-button').addEventListener('click', () => openItem());
  element('empty-add').addEventListener('click', () => openItem());
  document.querySelectorAll('.close-dialog').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
  ['search', 'category-filter', 'store-filter'].forEach(id => element(id).addEventListener(id === 'search' ? 'input' : 'change', render));
  document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => {
    statusFilter = button.dataset.status;
    document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab === button));
    render();
  }));
  element('item-list').addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const item = state.items.find(entry => entry.id === button.dataset.id);
    if (!item) return;
    if (button.dataset.action === 'image') { element('full-image').src = item.image; element('image-dialog').showModal(); }
    else if (button.dataset.action === 'edit') openItem(item);
    else if (Shopping.isComplete(item)) {
      if (confirm('要將此商品標記為未購買嗎？已購數量將歸零。')) { item.bought = 0; save(); render(); }
    } else { item.bought = item.target; save(); render(); }
  });
  itemForm.addEventListener('submit', event => {
    event.preventDefault();
    const fields = itemForm.elements;
    const name = fields.name.value.trim();
    if (!name) { fields.name.setCustomValidity('請輸入商品名稱'); fields.name.reportValidity(); return; }
    fields.name.setCustomValidity('');
    const item = { id: editingId || `${Date.now()}-${Math.random().toString(36).slice(2)}`, name, category: fields.category.value.trim(), store: fields.store.value.trim(), taiwanPrice: fields.taiwanPrice.value, japanPrice: fields.japanPrice.value, target: Number(fields.target.value), bought: Number(fields.bought.value), actualPrice: fields.actualPrice.value, note: fields.note.value.trim(), image: draftImage };
    const previousState = { ...state, items: [...state.items], categories: [...state.categories], stores: [...state.stores] };
    const index = state.items.findIndex(entry => entry.id === editingId);
    if (index >= 0) state.items[index] = item; else state.items.unshift(item);
    if (item.category && !state.categories.includes(item.category)) state.categories.push(item.category);
    if (item.store && !state.stores.includes(item.store)) state.stores.push(item.store);
    if (!save()) { state = previousState; return; }
    render(); element('item-dialog').close(); notify('商品已儲存');
  });
  itemForm.elements.name.addEventListener('input', () => itemForm.elements.name.setCustomValidity(''));
  element('delete-button').addEventListener('click', () => {
    if (!confirm('確定要刪除這個商品嗎？')) return;
    state.items = state.items.filter(item => item.id !== editingId);
    save(); render(); element('item-dialog').close(); notify('商品已刪除');
  });
  element('rate-button').addEventListener('click', () => {
    rateForm.elements.rate.value = state.rate?.value ?? '';
    renderRate(); element('rate-dialog').showModal();
  });
  rateForm.addEventListener('submit', event => {
    event.preventDefault();
    state.rateMode = 'manual';
    state.rate = { value: Number(rateForm.elements.rate.value), source: '自行輸入', updatedAt: new Date().toISOString() };
    save(); render(); element('rate-dialog').close(); notify('已儲存手動匯率');
  });
  element('auto-rate').addEventListener('click', () => {
    state.rateMode = 'auto';
    if (state.rate?.source === '自行輸入') state.rate = state.lastAutoRate ? { ...state.lastAutoRate, cached: true } : null;
    save(); element('rate-dialog').close(); render(); fetchRate();
  });
  load(); render(); fetchRate();
}