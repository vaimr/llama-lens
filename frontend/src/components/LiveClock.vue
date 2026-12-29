<template>
  <span class="live-clock mono dim">{{ text }}</span>
</template>

<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { locale } from '../i18n'
import { localeTag } from '../format'

const now = ref(new Date())
let timer = null
const text = computed(() => {
  try {
    return new Intl.DateTimeFormat(localeTag(locale.value), {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    }).format(now.value)
  } catch (e) {
    return now.value.toISOString().slice(0, 19).replace('T', ' ')
  }
})

function tick() {
  now.value = new Date()
}

onMounted(() => {
  tick()
  timer = setInterval(tick, 1000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<style scoped>
.live-clock { font-size: 12px; white-space: nowrap; }
</style>
