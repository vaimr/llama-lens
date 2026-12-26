<template>
  <button
    type="button"
    class="copy-btn mono"
    :class="{ copied }"
    :title="copied ? t('common.copied') : t('common.copy')"
    @click.stop="onCopy"
  >{{ copied ? t('common.copied') : t('common.copy') }}</button>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue'
import { copyText } from '../clipboard'
import { t } from '../i18n'

const props = defineProps({
  value: { type: [String, Number], default: '' }
})

const copied = ref(false)
let timer = null

async function onCopy() {
  if (props.value === null || props.value === undefined || props.value === '') return
  const ok = await copyText(String(props.value))
  if (!ok) return
  copied.value = true
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { copied.value = false; timer = null }, 1500)
}

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})
</script>

<style scoped>
.copy-btn {
  font-size: 9px;
  line-height: 1.4;
  padding: 0 5px;
  margin-left: 4px;
  border: 1px solid var(--card-border);
  border-radius: 6px;
  background: transparent;
  color: var(--text-faint);
  cursor: pointer;
  vertical-align: middle;
}
.copy-btn:hover { color: var(--cyan); border-color: var(--card-border-hover); }
.copy-btn.copied { color: var(--green); border-color: var(--green); }
</style>
