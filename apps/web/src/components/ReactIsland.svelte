<script lang="ts">
  import { onMount } from 'svelte'
  import { createElement, type ComponentType } from 'react'
  import { createRoot, type Root } from 'react-dom/client'

  let { component, props = {} }: { component: ComponentType<any>; props?: Record<string, unknown> } = $props()
  let host: HTMLDivElement
  let root: Root | undefined
  let mounted = false

  onMount(() => {
    root = createRoot(host)
    root.render(createElement(component, { ...props }))
    mounted = true
    return () => {
      mounted = false
      root?.unmount()
      root = undefined
    }
  })

  $effect(() => {
    const snapshot = { ...props }
    // The first render is done in onMount; avoid scheduling the same tree twice
    // on route entry where several React islands mount in one commit.
    if (!mounted || !root) return
    root.render(createElement(component, snapshot))
  })
</script>

<div bind:this={host} class="contents"></div>
