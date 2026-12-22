/* ======================================================
   Publication Scout – Accessible Custom Comic Dropdown
   Full WAI-ARIA listbox keyboard navigation & edge-flip
   ====================================================== */

const instances = [];
let globalsBound = false;
let uidCounter = 0;

function closeAll(except = null) {
    for (const inst of instances) {
        if (inst !== except) inst.close();
    }
}

function bindGlobalListeners() {
    if (globalsBound) return;
    globalsBound = true;

    document.addEventListener('click', () => closeAll());
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const openInst = instances.find(i => i.isOpen());
            if (openInst) {
                e.stopPropagation();
                openInst.close(true);
            }
        }
    });
}

function getOptionsSignature(select) {
    return `${select.value}||` + Array.from(select.options)
        .map(o => `${o.value}\u0000${o.textContent}`)
        .join('\u0001');
}

export function initCustomDropdowns() {
    bindGlobalListeners();
    const selects = document.querySelectorAll('select.filter-select, select.page-size-select');

    selects.forEach((select) => {
        if (select.dataset.customized) return;
        select.dataset.customized = 'true';

        const uid = ++uidCounter;
        const triggerId = `comic-select-trigger-${uid}`;
        const menuId = `comic-select-menu-${uid}`;
        const isPageSize = select.classList.contains('page-size-select');
        const isSortSelect = select.id === 'mobileSortSelect';

        const wrapper = document.createElement('div');
        wrapper.className = isPageSize ? 'comic-select comic-select-sm' : 'comic-select';

        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.id = triggerId;
        trigger.className = 'comic-select-trigger';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', menuId);
        if (select.getAttribute('aria-label')) {
            trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
        }

        const labelSpan = document.createElement('span');
        labelSpan.className = 'comic-select-label';

        const arrowSpan = document.createElement('span');
        arrowSpan.className = 'comic-select-arrow';
        arrowSpan.setAttribute('aria-hidden', 'true');
        arrowSpan.innerHTML = `<svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true"><path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd"/></svg>`;

        trigger.append(labelSpan, arrowSpan);

        const menu = document.createElement('ul');
        menu.id = menuId;
        menu.className = 'comic-select-menu';
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('aria-labelledby', triggerId);
        menu.tabIndex = -1;
        if (isPageSize) {
            menu.classList.add('comic-select-menu-up');
        }

        let activeIndex = -1;
        let lastSignature = '';
        let typeaheadBuf = '';
        let typeaheadTimer = null;

        const getOptionItems = () => Array.from(menu.querySelectorAll('.comic-select-option'));

        const setActiveIndex = (idx, scroll = true) => {
            const items = getOptionItems();
            if (items.length === 0) {
                activeIndex = -1;
                menu.removeAttribute('aria-activedescendant');
                trigger.removeAttribute('aria-activedescendant');
                return;
            }
            const clamped = Math.max(0, Math.min(idx, items.length - 1));
            activeIndex = clamped;
            items.forEach((li, i) => {
                li.classList.toggle('is-active', i === clamped);
            });
            const activeEl = items[clamped];
            if (activeEl) {
                menu.setAttribute('aria-activedescendant', activeEl.id);
                trigger.setAttribute('aria-activedescendant', activeEl.id);
                if (scroll && typeof activeEl.scrollIntoView === 'function') {
                    activeEl.scrollIntoView({ block: 'nearest' });
                }
            }
        };

        const selectIndex = (idx) => {
            const opt = select.options[idx];
            if (!opt) return;
            if (select.value !== opt.value) {
                select.value = opt.value;
                select.dispatchEvent(new Event('change', { bubbles: true }));
            }
            sync();
            close(true);
        };

        const positionMenu = () => {
            if (isPageSize) return;
            menu.classList.remove('comic-select-menu-up', 'comic-select-menu-right');
            const rect = trigger.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            const spaceAbove = rect.top;
            const estHeight = Math.min(280, Math.max(120, select.options.length * 40 + 16));
            if (spaceBelow < estHeight && spaceAbove > spaceBelow) {
                menu.classList.add('comic-select-menu-up');
            }
            const estWidth = Math.max(195, rect.width);
            if (rect.left + estWidth > window.innerWidth - 12 && rect.right - estWidth >= 12) {
                menu.classList.add('comic-select-menu-right');
            }
        };

        const renderOptions = (force = false) => {
            const sig = getOptionsSignature(select);
            if (!force && sig === lastSignature) return;
            lastSignature = sig;

            const selectedOpt = select.options[select.selectedIndex] || select.options[0];
            labelSpan.textContent = selectedOpt ? selectedOpt.textContent : '';
            wrapper.classList.toggle(
                'has-value',
                !isPageSize && !isSortSelect && select.value !== 'all'
            );

            menu.textContent = '';
            const frag = document.createDocumentFragment();
            Array.from(select.options).forEach((opt, idx) => {
                const li = document.createElement('li');
                li.id = `${menuId}-opt-${idx}`;
                li.className = 'comic-select-option';
                li.setAttribute('role', 'option');
                li.dataset.value = opt.value;
                const isSelected = opt.value === select.value;
                li.setAttribute('aria-selected', String(isSelected));
                if (isSelected) li.classList.add('selected');

                const check = document.createElement('span');
                check.className = 'comic-opt-check';
                check.setAttribute('aria-hidden', 'true');
                check.textContent = isSelected ? '✓' : '';

                const text = document.createElement('span');
                text.className = 'comic-opt-text';
                text.textContent = opt.textContent;

                li.append(check, text);

                li.addEventListener('pointermove', () => setActiveIndex(idx, false));
                li.addEventListener('click', (e) => {
                    e.stopPropagation();
                    selectIndex(idx);
                });

                frag.appendChild(li);
            });
            menu.appendChild(frag);
            if (wrapper.classList.contains('open')) {
                setActiveIndex(Math.max(0, select.selectedIndex), false);
            }
        };

        const sync = (force = false) => renderOptions(force);
        const isOpen = () => wrapper.classList.contains('open');

        const open = (focusIdx = null) => {
            closeAll(inst);
            renderOptions(false);
            positionMenu();
            wrapper.classList.add('open');
            trigger.setAttribute('aria-expanded', 'true');
            const initialIdx = focusIdx !== null ? focusIdx : Math.max(0, select.selectedIndex);
            setActiveIndex(initialIdx, true);
            menu.focus({ preventScroll: true });
        };

        const close = (returnFocus = false) => {
            if (!wrapper.classList.contains('open')) return;
            wrapper.classList.remove('open');
            trigger.setAttribute('aria-expanded', 'false');
            menu.removeAttribute('aria-activedescendant');
            trigger.removeAttribute('aria-activedescendant');
            activeIndex = -1;
            if (returnFocus) trigger.focus();
        };

        const handleTypeahead = (key) => {
            clearTimeout(typeaheadTimer);
            typeaheadBuf += key.toLowerCase();
            typeaheadTimer = setTimeout(() => { typeaheadBuf = ''; }, 500);
            const opts = Array.from(select.options);
            const matchIdx = opts.findIndex(o =>
                (o.textContent || '').trim().toLowerCase().startsWith(typeaheadBuf)
            );
            if (matchIdx !== -1) {
                if (isOpen()) setActiveIndex(matchIdx, true);
                else open(matchIdx);
            }
        };

        const inst = { sync, close, isOpen };
        instances.push(inst);

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isOpen()) close(false);
            else open();
        });

        trigger.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                open(Math.max(0, select.selectedIndex));
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                open(Math.max(0, select.selectedIndex));
            } else if (e.key === 'Home') {
                e.preventDefault();
                open(0);
            } else if (e.key === 'End') {
                e.preventDefault();
                open(Math.max(0, select.options.length - 1));
            } else if (e.key === 'Escape') {
                close(false);
            } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
                handleTypeahead(e.key);
            }
        });

        menu.addEventListener('keydown', (e) => {
            const count = select.options.length;
            if (count === 0) return;

            switch (e.key) {
                case 'ArrowDown':
                    e.preventDefault();
                    setActiveIndex((activeIndex + 1) % count, true);
                    break;
                case 'ArrowUp':
                    e.preventDefault();
                    setActiveIndex((activeIndex - 1 + count) % count, true);
                    break;
                case 'Home':
                    e.preventDefault();
                    setActiveIndex(0, true);
                    break;
                case 'End':
                    e.preventDefault();
                    setActiveIndex(count - 1, true);
                    break;
                case 'Enter':
                case ' ':
                    e.preventDefault();
                    if (activeIndex >= 0) selectIndex(activeIndex);
                    break;
                case 'Escape':
                    e.preventDefault();
                    e.stopPropagation();
                    close(true);
                    break;
                case 'Tab':
                    close(false);
                    break;
                default:
                    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        handleTypeahead(e.key);
                    }
            }
        });

        menu.addEventListener('focusout', (e) => {
            if (!wrapper.contains(e.relatedTarget)) {
                close(false);
            }
        });

        select.addEventListener('change', () => sync(false));

        select.parentNode.insertBefore(wrapper, select);
        select.classList.add('sr-only');
        select.setAttribute('aria-hidden', 'true');
        select.tabIndex = -1;
        wrapper.append(trigger, menu, select);

        renderOptions(true);
    });
}

export function syncCustomDropdowns() {
    for (const inst of instances) inst.sync(false);
}
