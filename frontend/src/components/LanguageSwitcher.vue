<template>
  <div class="lang-root">
    <!-- Desktop: visible segmented buttons -->
    <div class="lang-desktop" role="group" :aria-label="t('langSwitcher.label')">
      <button
        v-for="code in SUPPORTED"
        :key="code"
        type="button"
        class="lang-segment"
        :class="{ active: locale === code }"
        :aria-pressed="locale === code ? 'true' : 'false'"
        :aria-label="segmentLabel(code)"
        :data-testid="'lang-segment-' + code"
        @click="choose(code)"
      >{{ t('language.' + code) }}</button>
    </div>

    <!-- Mobile: globe toggle + focus-trapped menu -->
    <button
      ref="triggerRef"
      type="button"
      class="lang-mobile-btn"
      :aria-label="t('langSwitcher.menu')"
      :aria-haspopup="'menu'"
      :aria-expanded="menuOpen ? 'true' : 'false'"
      data-testid="lang-mobile-btn"
      @click="toggleMenu"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6" />
        <path d="M3 12h18M12 3c2.8 2.6 4 5.6 4 9s-1.2 6.4-4 9c-2.8-2.6-4-5.6-4-9s1.2-6.4 4-9z" fill="none" stroke="currentColor" stroke-width="1.6" />
      </svg>
    </button>

    <div v-if="menuOpen" class="lang-backdrop" data-testid="lang-backdrop" @click="closeMenu"></div>
    <div
      v-if="menuOpen"
      ref="menuRef"
      class="lang-menu glass"
      role="menu"
      :aria-label="t('langSwitcher.choose')"
      data-testid="lang-menu"
    >
      <button
        v-for="code in SUPPORTED"
        :key="code"
        type="button"
        role="menuitemradio"
        class="lang-menu-item"
        :class="{ active: locale === code }"
        :aria-checked="locale === code ? 'true' : 'false'"
        :aria-pressed="locale === code ? 'true' : 'false'"
        :aria-label="segmentLabel(code)"
        :data-testid="'lang-menu-item-' + code"
        @click="chooseFromMenu(code)"
      >{{ t('language.' + code) }}</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { locale, setLocale, SUPPORTED, t } from '../i18n'
import { useFocusTrap } from '../useFocusTrap'

const menuOpen = ref(false)
const menuRef = ref(null)
const triggerRef = ref(null)

function segmentLabel(code) {
  return `${t('langSwitcher.label')}: ${t('language.' + code)}`
}

useFocusTrap(menuRef, computed(() => menuOpen.value), {
  onEscape: () => closeMenu()
})

function toggleMenu() {
  menuOpen.value = !menuOpen.value
}

function closeMenu() {
  menuOpen.value = false
}

function choose(code) {
  setLocale(code)
}

function chooseFromMenu(code) {
  setLocale(code)
  closeMenu()
}
</script>

<style scoped>
.lang-root { position: relative; display: inline-flex; align-items: center; }

.lang-desktop { display: inline-flex; gap: 2px; }
.lang-segment {
  background: var(--menu-bg);
  color: var(--text-dim);
  border: 1px solid var(--card-border);
  font-size: 11px;
  font-family: inherit;
  padding: 4px 8px;
  cursor: pointer;
  letter-spacing: 0.04em;
}
.lang-segment:first-child { border-radius: 6px 0 0 6px; }
.lang-segment:last-child { border-radius: 0 6px 6px 0; }
.lang-segment + .lang-segment { border-left-width: 0; }
.lang-segment:hover { color: var(--text); border-color: var(--card-border-hover); }
.lang-segment.active {
  color: var(--cyan, var(--text));
  border-color: var(--card-border-hover);
  background: color-mix(in srgb, var(--cyan) 10%, transparent);
}

.lang-mobile-btn {
  display: none;
  background: var(--menu-bg);
  color: var(--text-dim);
  border: 1px solid var(--card-border);
  border-radius: 6px;
  padding: 4px 7px;
  cursor: pointer;
  align-items: center;
}
.lang-mobile-btn:hover { color: var(--text); border-color: var(--card-border-hover); }

.lang-backdrop {
  position: fixed;
  inset: 0;
  z-index: 70;
}
.lang-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 71;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 120px;
  padding: 6px;
  border-radius: 8px;
  border: 1px solid var(--card-border);
}
.lang-menu-item {
  background: transparent;
  color: var(--text-dim);
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 12px;
  font-family: inherit;
  padding: 6px 10px;
  text-align: left;
  cursor: pointer;
}
.lang-menu-item:hover { color: var(--text); background: color-mix(in srgb, var(--cyan) 8%, transparent); }
.lang-menu-item.active {
  color: var(--cyan, var(--text));
  border-color: var(--card-border-hover);
}

@media (max-width: 768px) {
  .lang-desktop { display: none; }
  .lang-mobile-btn { display: inline-flex; }
}
</style>