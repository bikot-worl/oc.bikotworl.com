const DATA_SOURCE = 'data/dibujos.json';
const LINKS_SOURCE = 'data/config/arroba.json';
const sidebar = document.getElementById("mySidebar");
const menuOverlay = document.getElementById("menuOverlay");
const views = document.querySelectorAll('.main-content');
const searchInput = document.getElementById('searchInput');
const contentGallery = document.getElementById('contentGallery');
const loadingOverlay = document.getElementById('loadingOverlay');

let allContentData = [];
let mentionLinks = {};
let currentFilteredData = [];
let currentIndex = 0;
let lightboxMediaList = [];
let lightboxIndex = 0;

function isMobile() { return window.innerWidth < 900; }

/* localStorage puede lanzar excepción (modo privado, cookies bloqueadas) */
const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};

/* Codifica cada segmento de la ruta (espacios, acentos, # y ? en nombres de archivo) */
function encodePath(p) { return p.split('/').map(encodeURIComponent).join('/'); }

/* Convierte ../gallery/Meli/x.png -> gallery/Meli/x.png (la home vive en la raíz) */
function rootPath(p) { return p.replace(/^(\.\.\/)+/, ''); }

/* Miniatura generada por make_thumbs.py: thumbs/Meli/x.png.webp (si no existe, se usa el original) */
function thumbPath(p) { return 'thumbs/' + rootPath(p).replace(/^gallery\//, '') + '.webp'; }

function escapeHTML(t) {
    return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function closeMenu() {
    if (!sidebar) return;
    sidebar.style.width = "0";
    sidebar.classList.remove('open');
    const burger = document.querySelector('.menu-icon');
    if (burger) { burger.setAttribute('aria-expanded', 'false'); burger.setAttribute('aria-label', 'Abrir menú'); }
    if (menuOverlay) menuOverlay.style.display = "none";
    const drawer = document.getElementById('drawerPersonajes');
    if (drawer) {
        drawer.classList.remove('active');
        const header = drawer.previousElementSibling;
        if (header) { header.classList.remove('active'); header.setAttribute('aria-expanded', 'false'); }
    }
}

function toggleMenu() {
    if (sidebar.classList.contains('open')) {
        closeMenu();
    } else {
        sidebar.style.width = "280px";
        sidebar.classList.add('open');
        if (menuOverlay) menuOverlay.style.display = "block";
        const burger = document.querySelector('.menu-icon');
        if (burger) { burger.setAttribute('aria-expanded', 'true'); burger.setAttribute('aria-label', 'Cerrar menú'); }
    }
}

function toggleCharactersDrawer(headerElement) {
    const drawer = document.getElementById('drawerPersonajes');
    if (drawer) {
        headerElement.classList.toggle('active');
        drawer.classList.toggle('active');
        headerElement.setAttribute('aria-expanded', headerElement.classList.contains('active'));
    }
}

function showScreen(screenId, shouldPush = true) {
    if (isMobile()) closeMenu();
    views.forEach(view => view.classList.remove('active'));
    const activeView = document.getElementById(screenId);
    if (activeView) activeView.classList.add('active');
    if (screenId === 'home-screen') {
        document.body.classList.remove('no-scroll');
        if (shouldPush) {
            const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
            window.history.pushState({ screen: 'home' }, '', cleanUrl);
        }
    }
}

function resetHome() {
    if (searchInput) searchInput.value = '';
    renderGallery(allContentData);
    showScreen('home-screen', true);
}

function parseMentions(text) {
    if (!text) return "";
    return escapeHTML(text).replace(/@[a-zA-Z0-9_]+/g, (match) => {
        const searchKey = match.toLowerCase();
        const key = Object.keys(mentionLinks).find(k => k.toLowerCase() === searchKey);
        const link = key ? mentionLinks[key] : null;
        if (link) return `<a href="${escapeHTML(link)}" target="_blank" rel="noopener" class="mention-link">${match}</a>`;
        return match;
    });
}

function crearTag(texto, clase, contenedor) {
    const span = document.createElement('span');
    const cleanTag = texto.replace(/[%_$]/g, '');
    let claseFinal;
    if (texto === '+18' || texto.startsWith('%')) claseFinal = 'tag-artist';
    else if (texto.startsWith('$')) claseFinal = 'tag-blue';
    else if (texto.endsWith('_')) claseFinal = 'tag-colab';
    else claseFinal = 'tag-oc';
    span.className = `tag-item ${claseFinal}`;
    span.innerText = cleanTag;
    span.onclick = (e) => { e.stopPropagation(); filterByTag(cleanTag.toLowerCase()); };
    contenedor.appendChild(span);
}

function formatTimestamp(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    const d = date.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const t = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: true });
    return `${d} • ${t}`;
}

function buildLightbox() {
    if (document.getElementById('lightboxOverlay')) return;
    const overlay = document.createElement('div');
    overlay.id = 'lightboxOverlay';
    overlay.innerHTML = `
        <button class="close-lightbox" id="lightboxClose" aria-label="Cerrar">&times;</button>
        <button class="lightbox-arrow prev" id="lightboxPrev" aria-label="Anterior"><i class="fas fa-chevron-left"></i></button>
        <img id="lightboxImg" src="" alt="Vista ampliada" draggable="false">
        <button class="lightbox-arrow next" id="lightboxNext" aria-label="Siguiente"><i class="fas fa-chevron-right"></i></button>
    `;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeLightbox(); });
    document.getElementById('lightboxClose').addEventListener('click', closeLightbox);
    document.getElementById('lightboxPrev').addEventListener('click', (e) => { e.stopPropagation(); lightboxNav(-1); });
    document.getElementById('lightboxNext').addEventListener('click', (e) => { e.stopPropagation(); lightboxNav(1); });
}

function openLightbox(mediaList, startIndex) {
    buildLightbox();
    lightboxMediaList = mediaList.filter(u => !u.match(/\.(mp4|webm|mov)$/i));
    lightboxIndex = Math.min(startIndex, lightboxMediaList.length - 1);
    if (lightboxMediaList.length === 0) return;
    setLightboxImage(lightboxIndex);
    document.getElementById('lightboxOverlay').classList.add('active');
    document.body.classList.add('no-scroll');
    const showArrows = lightboxMediaList.length > 1;
    document.getElementById('lightboxPrev').style.display = showArrows ? '' : 'none';
    document.getElementById('lightboxNext').style.display = showArrows ? '' : 'none';
}

function setLightboxImage(idx) {
    const img = document.getElementById('lightboxImg');
    if (!img) return;
    img.style.opacity = '0';
    img.style.transform = 'scale(0.93)';
    img.src = lightboxMediaList[idx];
    img.onload = () => {
        img.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
        img.style.opacity = '1';
        img.style.transform = 'scale(1)';
    };
}

function lightboxNav(direction) {
    lightboxIndex = (lightboxIndex + direction + lightboxMediaList.length) % lightboxMediaList.length;
    setLightboxImage(lightboxIndex);
}

function closeLightbox() {
    const overlay = document.getElementById('lightboxOverlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    if (!document.getElementById('view-screen').classList.contains('active')) {
        document.body.classList.remove('no-scroll');
    }
}

function updateMediaDisplay(item, targetIdx = 0) {
    const mediaSlider = document.getElementById('mediaSlider');
    const dotsContainer = document.getElementById('carouselDots');
    const tagsContainer = document.getElementById('viewTags');
    const descText = document.getElementById('viewDescription');
    const timeDisplay = document.getElementById('viewTimestamp');
    if (!mediaSlider) return;
    mediaSlider.innerHTML = '';
    if (dotsContainer) dotsContainer.innerHTML = '';
    const mediaList = item.fileURL;
    const descList = item.description;
    const timeList = item.timestamp;
    const imageURLs = mediaList.filter(u => !u.match(/\.(mp4|webm|mov)$/i));
    mediaList.forEach((url, idx) => {
        const slide = document.createElement('div');
        slide.className = 'media-slide';
        const isVideo = url.match(/\.(mp4|webm|mov)$/i);
        if (isVideo) {
            slide.innerHTML = `<video controls autoplay loop src="${url}"></video>`;
        } else {
            const img = document.createElement('img');
            img.src = encodePath(rootPath(url));
            img.decoding = 'async';
            const personTag = item.tags ? item.tags.find(t => t.startsWith('$')) : null;
            const name = personTag ? personTag.replace('$', '') : 'Personaje';
            img.alt = `${name} - Dibujo por Bikot: ${descList[0] || ''}`;
            img.onload = () => img.classList.add('img-loaded');
            if (img.complete) img.classList.add('img-loaded');
            img.addEventListener('click', (e) => {
                e.stopPropagation();
                const imgIdx = imageURLs.indexOf(url);
                openLightbox(imageURLs, imgIdx >= 0 ? imgIdx : 0);
            });
            slide.appendChild(img);
        }
        mediaSlider.appendChild(slide);
        if (mediaList.length > 1 && dotsContainer) {
            const dot = document.createElement('div');
            dot.className = `dot ${idx === targetIdx ? 'active' : ''}`;
            dot.addEventListener('click', () => { mediaSlider.scrollTo({ left: mediaSlider.offsetWidth * idx, behavior: 'smooth' }); });
            dotsContainer.appendChild(dot);
        }
    });
    const updateUIForIndex = (index) => {
        const currentURL = mediaList[index];
        const currentDesc = descList[index] || descList[0] || "";
        const currentTime = timeList[index] || timeList[0] || "";
        if (descText) {
            descText.innerHTML = parseMentions(currentDesc);
            descText.style.display = currentDesc ? 'block' : 'none';
        }
        if (timeDisplay) timeDisplay.innerText = formatTimestamp(currentTime);
        const urlParam = encodeURIComponent(currentURL);
        const newUrl = window.location.protocol + "//" + window.location.host + window.location.pathname + '?img=' + urlParam;
        if (document.getElementById('view-screen') && document.getElementById('view-screen').classList.contains('active')) {
            window.history.replaceState({ screen: 'view', item: item }, '', newUrl);
        }
    };
    setTimeout(() => {
        const slideWidth = mediaSlider.offsetWidth;
        if (slideWidth > 0) mediaSlider.scrollLeft = slideWidth * targetIdx;
        updateUIForIndex(targetIdx);
    }, 50);
    mediaSlider.onscroll = () => {
        const width = mediaSlider.offsetWidth;
        if (width === 0) return;
        const index = Math.round(mediaSlider.scrollLeft / width);
        if (dotsContainer) {
            const dots = dotsContainer.querySelectorAll('.dot');
            dots.forEach((d, i) => d.classList.toggle('active', i === index));
        }
        updateUIForIndex(index);
    };
    if (tagsContainer) {
        tagsContainer.innerHTML = '';
        if (item.tags) item.tags.forEach(tag => crearTag(tag, 'tag-oc', tagsContainer));
    }
}

function openFullView(item, shouldPush = true) {
    if (!item) return;
    currentIndex = currentFilteredData.findIndex(d => d.fileURL[0] === item.fileURL[0]);
    showScreen('view-screen', false);
    if (shouldPush) {
        const firstURL = item.fileURL[0];
        const urlParam = encodeURIComponent(firstURL);
        window.history.pushState({ screen: 'view', item: item }, '', `?img=${urlParam}`);
    }
    updateMediaDisplay(item);
}

function navigateGallery(direction) {
    if (currentFilteredData.length === 0) return;
    currentIndex += direction;
    if (currentIndex >= currentFilteredData.length) currentIndex = 0;
    if (currentIndex < 0) currentIndex = currentFilteredData.length - 1;
    updateMediaDisplay(currentFilteredData[currentIndex]);
}

window.onpopstate = function(event) {
    if (event.state && event.state.screen === 'view') {
        openFullView(event.state.item, false);
    } else {
        document.body.classList.remove('no-scroll');
        showScreen('home-screen', false);
    }
};

function shareCurrentMedia() {
    const url = window.location.href;
    const mediaSlider = document.getElementById('mediaSlider');
    if (!mediaSlider) return;
    const width = mediaSlider.offsetWidth;
    const index = Math.round(mediaSlider.scrollLeft / width);
    const activeSlide = mediaSlider.querySelectorAll('.media-slide')[index];
    const activeMedia = activeSlide ? activeSlide.querySelector('img, video') : null;
    const toast = document.getElementById('shareToast');
    const toastImg = document.getElementById('toastImg');
    const copy = (navigator.clipboard && navigator.clipboard.writeText)
        ? navigator.clipboard.writeText(url)
        : Promise.reject(new Error('Clipboard no disponible'));
    copy.catch(() => {
        const el = document.createElement('textarea');
        el.value = url;
        document.body.appendChild(el);
        el.select();
        try { document.execCommand('copy'); } finally { document.body.removeChild(el); }
    }).then(() => {
        if (toast && toastImg && activeMedia && activeMedia.tagName === 'IMG') {
            toastImg.src = activeMedia.src;
            toastImg.style.display = 'block';
        } else if (toastImg) {
            toastImg.style.display = 'none';
        }
        if (toast) {
            toast.classList.add('show');
            setTimeout(() => toast.classList.remove('show'), 3000);
        }
    });
}

function renderContentCard(item, index = 0) {
    /* <a> real: se puede abrir en pestaña nueva, es navegable con teclado y rastreable */
    const card = document.createElement('a');
    card.className = 'content-card';
    card.href = item._postUrl;

    const personTag = item.tags ? item.tags.find(t => t.startsWith('$')) : null;
    const name = personTag ? personTag.replace('$', '') : 'Personaje';
    card.setAttribute('aria-label', `${name} - ver publicación`);

    const firstURL = item.fileURL[0];
    const isVideo = /\.(mp4|webm|mov)$/i.test(firstURL);

    const img = document.createElement('img');
    img.className = 'card-media';
    img.decoding = 'async';
    /* Las tarjetas son cuadradas (aspect-ratio en CSS), así que no hay saltos de diseño */
    img.alt = `${name} - Galería Bikot`;

    /* Solo las primeras visibles se cargan ya; el resto, al acercarse al viewport */
    if (index < 6) {
        img.loading = 'eager';
        if (index < 3) img.fetchPriority = 'high';
    } else {
        img.loading = 'lazy';
    }

    const original = encodePath(rootPath(firstURL));
    img.onerror = () => {
        img.onerror = null;
        if (isVideo) {
            /* Sin miniatura todavía -> el propio navegador muestra un fotograma del video */
            const vid = document.createElement('video');
            vid.className = 'card-media loaded';
            vid.muted = true;
            vid.playsInline = true;
            vid.preload = 'metadata';
            vid.setAttribute('aria-hidden', 'true');
            vid.src = original + '#t=0.5';
            img.replaceWith(vid);
        } else {
            img.src = original;           // sin miniatura todavía -> imagen original
        }
    };
    img.onload = () => img.classList.add('loaded');
    img.src = encodePath(thumbPath(firstURL));
    if (img.complete && img.naturalWidth) img.classList.add('loaded');
    card.appendChild(img);

    if (isVideo) {
        const badge = document.createElement('span');
        badge.className = 'card-video-badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.innerHTML = '<i class="fas fa-play-circle"></i>';
        card.appendChild(badge);
    }

    card.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        addRipple(card, e);
        setTimeout(() => { window.location.href = item._postUrl; }, 120);
    });

    return card;
}

function addRipple(el, e) {
    const ripple = document.createElement('span');
    ripple.className = 'ripple-effect';
    const rect = el.getBoundingClientRect();
    ripple.style.left = (e.clientX - rect.left) + 'px';
    ripple.style.top = (e.clientY - rect.top) + 'px';
    el.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove());
}

function showSkeletons() {
    if (!contentGallery) return;
    contentGallery.innerHTML = '';
    for (let i = 0; i < 12; i++) {
        const skeleton = document.createElement('div');
        skeleton.className = 'content-card skeleton';
        contentGallery.appendChild(skeleton);
    }
}

async function loadContent() {
    showSkeletons();
    try {
        const [linksRes, response] = await Promise.all([
            fetch(LINKS_SOURCE).catch(() => null),   // las menciones son opcionales
            fetch(DATA_SOURCE)
        ]);
        if (linksRes && linksRes.ok) { try { mentionLinks = await linksRes.json(); } catch (e) {} }
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const rawData = await response.json();
        const valid = rawData.filter(item => item && item.fileURL);
        allContentData = valid.map((item, i) => ({
            ...item,
            fileURL: Array.isArray(item.fileURL) ? item.fileURL : [item.fileURL],
            description: Array.isArray(item.description) ? item.description : [item.description || ''],
            timestamp: Array.isArray(item.timestamp) ? item.timestamp : [item.timestamp],
            /* misma numeración que newfile.py: el más reciente tiene el número más alto */
            _postUrl: `posts/publicacion_${valid.length - i}.html`
        }));
        renderGallery(allContentData);
        procesarUrlCompartida();
        procesarBusquedaUrl();
    } catch (error) {
        console.error('Error de carga:', error);
        if (contentGallery) contentGallery.innerHTML = '<p class="gallery-message error">No se pudo cargar la galería. Recarga la página.</p>';
    } finally {
        hideLoading();
    }
}

function hideLoading() {
    if (!loadingOverlay) return;
    loadingOverlay.style.opacity = '0';
    setTimeout(() => { loadingOverlay.style.display = 'none'; }, 500);
}

/* Soporta ?search=meli (los tags de cada publicación enlazan aquí) */
function procesarBusquedaUrl() {
    const q = new URLSearchParams(window.location.search).get('search');
    if (q && searchInput) { searchInput.value = q; filterContent(); }
}

function renderGallery(data) {
    if (!contentGallery) return;
    const showNSFW = store.get('showNSFW') === 'true';
    const newFilteredData = data.filter(item => {
        const isNSFW = item.tags && item.tags.includes('+18');
        return !isNSFW || showNSFW;
    });

    const sameList = currentFilteredData.length === newFilteredData.length &&
        newFilteredData.every((it, i) => it === currentFilteredData[i]);
    if (sameList && contentGallery.querySelector('.content-card:not(.skeleton)')) return;

    currentFilteredData = newFilteredData;
    contentGallery.innerHTML = '';

    if (currentFilteredData.length === 0) {
        contentGallery.innerHTML = '<p class="gallery-message">No hay resultados.</p>';
        return;
    }
    
    const fragment = document.createDocumentFragment();
    currentFilteredData.forEach((item, i) => {
        try {
            const card = renderContentCard(item, i);
            fragment.appendChild(card);
        } catch(e) { console.error("Error en item:", item, e); }
    });
    contentGallery.appendChild(fragment);
}

function filterContent() {
    if (!searchInput) return;
    const query = searchInput.value.toLowerCase().trim();
    if (query === "") { renderGallery(allContentData); return; }
    const terminos = query.split(/\s+/);
    const filtered = allContentData.filter(item => {
        const urls = item.fileURL.join(' ');
        const textoLimpio = ((item.tags ? item.tags.join(' ') : '') + ' ' + (item.description.join(' ') || '') + ' ' + urls).replace(/[%_$]/g, '').toLowerCase();
        return terminos.every(t => textoLimpio.includes(t));
    });
    renderGallery(filtered);
}

function filterByTag(tag) {
    if (searchInput) { searchInput.value = tag; filterContent(); }
    showScreen('home-screen');
}

function toggleAnimationSetting() {
    const checkBox = document.getElementById('skipAnimCheck');
    if (checkBox) store.set('skipIntro', checkBox.checked);
}

function toggleNSFWSetting(checkbox) {
    if (checkbox.checked) {
        const modal = document.getElementById('nsfw-auth-modal');
        if (modal) modal.style.display = 'flex';
        checkbox.checked = false;
    } else {
        store.set('showNSFW', 'false');
        renderGallery(allContentData);
    }
}

function confirmNSFW(isAdult) {
    const modal = document.getElementById('nsfw-auth-modal');
    const nsfwCheck = document.getElementById('showNSFWCheck');
    store.set('showNSFW', isAdult ? 'true' : 'false');
    if (nsfwCheck) nsfwCheck.checked = isAdult;
    renderGallery(allContentData);
    if (modal) modal.style.display = 'none';
}

function startApp() {
    loadContent();
    document.addEventListener('keydown', e => {
        const lbOverlay = document.getElementById('lightboxOverlay');
        if (lbOverlay && lbOverlay.classList.contains('active')) {
            if (e.key === 'ArrowRight') lightboxNav(1);
            if (e.key === 'ArrowLeft') lightboxNav(-1);
            if (e.key === 'Escape') closeLightbox();
            return;
        }
        const viewScreen = document.getElementById('view-screen');
        if (viewScreen && viewScreen.classList.contains('active')) {
            if (e.key === 'Escape') showScreen('home-screen');
        }
    });
    const intro = document.getElementById('intro-iframe');
    const shouldSkip = store.get('skipIntro') === 'true';
    const skipAnimCheck = document.getElementById('skipAnimCheck');
    const nsfwCheck = document.getElementById('showNSFWCheck');
    const shouldShowNSFW = store.get('showNSFW') === 'true';
    if (skipAnimCheck) skipAnimCheck.checked = shouldSkip;
    if (nsfwCheck) nsfwCheck.checked = shouldShowNSFW;
    if (shouldSkip || !intro) {
        if (intro) intro.remove();
        document.body.classList.remove('no-scroll');
    } else {
        setTimeout(() => {
            intro.style.opacity = '0';
            document.body.classList.remove('no-scroll');
            setTimeout(() => intro.remove(), 1000);
        }, 5500);
    }
    const params = new URLSearchParams(window.location.search);
    if (!params.get('img')) {
        showScreen('home-screen', false);
        if (!params.get('search')) {
            const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
            window.history.replaceState({ screen: 'home' }, '', cleanUrl);
        }
    }
}

function procesarUrlCompartida() {
    const params = new URLSearchParams(window.location.search);
    const imagenUrl = params.get('img');
    if (imagenUrl) {
        const limpiarPath = decodeURIComponent(imagenUrl).trim();
        const encontrado = allContentData.findIndex(item => {
            if (Array.isArray(item.fileURL)) {
                return item.fileURL.some(u => u.trim() === limpiarPath);
            }
            return item.fileURL && item.fileURL.trim() === limpiarPath;
        });
        if (encontrado !== -1) {
            currentIndex = encontrado;
            const item = allContentData[encontrado];
            const subIdx = item.fileURL.findIndex(u => u.trim() === limpiarPath);
            setTimeout(() => { openFullView(item, false); updateMediaDisplay(item, subIdx >= 0 ? subIdx : 0); }, 150);
        }
    }
}

document.addEventListener('DOMContentLoaded', startApp);

window.addEventListener('resize', () => {
    if (sidebar && !sidebar.classList.contains('open')) sidebar.style.width = "0";
});

window.toggleAnimationSetting = toggleAnimationSetting;
window.toggleNSFWSetting = toggleNSFWSetting;
window.confirmNSFW = confirmNSFW;
window.showScreen = showScreen;
window.resetHome = resetHome;
window.toggleMenu = toggleMenu;
window.filterContent = filterContent;
window.filterByTag = filterByTag;
window.closeMenu = closeMenu;
window.shareCurrentMedia = shareCurrentMedia;
window.toggleCharactersDrawer = toggleCharactersDrawer;
window.navigateGallery = navigateGallery;
