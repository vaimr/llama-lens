<template>
  <div class="theme-root">
    <!-- Desktop: select + simplified toggle -->
    <div class="theme-desktop">
      <label class="theme-switch">
        <span class="ts-label">{{ t('themeSwitcher.label') }}</span>
        <select :value="themeState.id" @change="onChange">
          <option v-for="th in THEMES" :key="th.id" :value="th.id">{{ themeLabel(th) }}</option>
        </select>
      </label>
      <button
        type="button"
        class="simplified-toggle"
        :class="{ on: settings.simplified }"
        :aria-pressed="settings.simplified ? 'true' : 'false'"
        :title="settings.simplified ? t('ui.simplifiedOn') : t('ui.simplifiedOff')"
        :aria-label="t('ui.simplified')"
        data-testid="simplified-toggle"
        @click="toggleSimplified"
      >{{ t('ui.simplified') }}</button>
    </div>

    <!-- Mobile: menu button + focus-trapped menu -->
    <button
      ref="triggerRef"
      type="button"
      class="theme-mobile-btn"
      :aria-label="t('themeMenu.menu')"
      aria-haspopup="menu"
      :aria-expanded="menuOpen ? 'true' : 'false'"
      data-testid="theme-mobile-btn"
      @click="toggleMenu"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6" />
        <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5 5l2.1 2.1M16.9 16.9L19 19M19 5l-2.1 2.1M7.1 16.9L5 19" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      </svg>
    </button>

    <div v-if="menuOpen" class="theme-backdrop" data-testid="theme-backdrop" @click="closeMenu"></div>
    <div
      v-if="menuOpen"
      ref="menuRef"
      class="theme-menu glass"
      role="menu"
      :aria-label="t('themeSwitcher.label')"
      data-testid="theme-menu"
    >
      <button
        v-for="th in THEMES"
        :key="th.id"
        type="button"
        role="menuitemradio"
        class="theme-menu-item"
        :class="{ active: themeState.id === th.id }"
        :aria-checked="themeState.id === th.id ? 'true' : 'false'"
        :data-testid="'theme-item-' + th.id"
        @click="chooseTheme(th)"
      >{{ themeLabel(th) }}</button>
      <button
        type="button"
        class="theme-menu-item simplified-toggle"
        :class="{ on: settings.simplified }"
        :aria-pressed="settings.simplified ? 'true' : 'false'"
        :aria-label="t('ui.simplified')"
        data-testid="simplified-toggle-menu"
        @click="toggleSimplified"
      >{{ t('ui.simplified') }}</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { THEMES, themeState, setTheme } from '../theme'
import { settings, setSimplified } from '../settings'
import { t } from '../i18n'
import { useFocusTrap } from '../useFocusTrap'

const menuOpen = ref(false)
const menuRef = ref(null)
const triggerRef = ref(null)

function themeLabel(th) {
  const name = t('theme.' + th.id)
  return name === 'theme.' + th.id ? th.label : name
}

function onChange(e) {
  setTheme(e.target.value)
}

function toggleSimplified() {
  setSimplified(!settings.simplified)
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

function chooseTheme(th) {
  setTheme(th.id)
  closeMenu()
}
</script>

<style scoped>
.theme-root { position: relative; display: inline-flex; align-items: center; }

.theme-desktop { display: inline-flex; align-items: center; gap: 6px; }
.theme-switch { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.ts-label { font-size: 11px; color: var(--text-faint); }
.theme-switch select {
  background: var(--menu-bg);
  color: var(--text);
  border: 1px solid var(--card-border);
  border-radius: 6px;
  font-size: 12px;
  padding: 4px 8px;
  outline: none;
  cursor: pointer;
}
.theme-switch select:hover { border-color: var(--card-border-hover); }

.simplified-toggle {
  background: var(--menu-bg);
  color: var(--text-dim);
  border: 1px solid var(--card-border);
  border-radius: 6px;
  font-size: 11px;
  font-family: inherit;
  padding: 4px 8px;
  cursor: pointer;
  white-space: nowrap;
}
.simplified-toggle:hover { color: var(--text); border-color: var(--card-border-hover); }
.simplified-toggle.on {
  color: var(--cyan, var(--text));
  border-color: var(--card-border-hover);
  background: color-mix(in srgb, var(--cyan) 10%, transparent);
}

.theme-mobile-btn {
  display: none;
  background: var(--menu-bg);
  color: var(--text-dim);
  border: 1px solid var(--card-border);
  border-radius: 6px;
  padding: 4px 7px;
  cursor: pointer;
  align-items: center;
}
.theme-mobile-btn:hover { color: var(--text); border-color: var(--card-border-hover); }

.theme-backdrop { position: fixed; inset: 0; z-index: 70; }
.theme-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 71;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 150px;
  max-height: 60vh;
  overflow-y: auto;
  padding: 6px;
  border-radius: 8px;
  border: 1px solid var(--card-border);
}
.theme-menu-item {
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
.theme-menu-item:hover { color: var(--text); background: color-mix(in srgb, var(--cyan) 8%, transparent); }
.theme-menu-item.active { color: var(--cyan, var(--text)); border-color: var(--card-border-hover); }
.theme-menu-item.simplified-toggle { margin-top: 4px; border-top: 1px solid var(--card-border); border-radius: 0 0 6px 6px; }

@media (max-width: 768px) {
  .theme-desktop { display: none; }
  .theme-mobile-btn { display: inline-flex; }
}
</style>