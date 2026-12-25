<script lang="ts">
  import { onMount } from 'svelte'
  import { createElement, type ComponentType } from 'react'
  import { createRoot, type Root } from 'react-dom/client'

  let { component, props = {} }: { component: ComponentType<any>; props?: Record<string, unknown> } = $props()
  let host: HTMLDivElement
  let root: Root | undefined

  onMount(() => {
    root = createRoot(host)
    root.render(createElement(component, { ...props }))
    return () => root?.unmount()
  })

  $effect(() => {
    const snapshot = { ...props }
    if (root) root.render(createElement(component, snapshot))
  })
</script>

<div bind:this={host} class="contents"></div>
