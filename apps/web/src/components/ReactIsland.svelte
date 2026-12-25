<script lang="ts">
  import { onMount } from 'svelte'
  import { createElement, type ComponentType } from 'react'
  import { createRoot, type Root } from 'react-dom/client'

  let { component, props = {} }: { component: ComponentType<any>; props?: Record<string, unknown> } = $props()
  let host: HTMLDivElement
  let root: Root | undefined
  let mounted = false
  let rendered: Record<string, unknown> | null = null
  let renderedComponent: ComponentType<any> | null = null

  function sameProps(a: Record<string, unknown>, b: Record<string, unknown>) {
    const ak = Object.keys(a)
    const bk = Object.keys(b)
    if (ak.length !== bk.length) return false
    for (const key of ak) {
      if (!Object.is(a[key], b[key])) return false
    }
    return true
  }

  onMount(() => {
    root = createRoot(host)
    const snapshot = { ...props }
    rendered = snapshot
    renderedComponent = component
    root.render(createElement(component, snapshot))
    mounted = true
    return () => {
      mounted = false
      rendered = null
      renderedComponent = null
      root?.unmount()
      root = undefined
    }
  })

  $effect(() => {
    const snapshot = { ...props }
    const nextComponent = component
    // The first render is done in onMount; avoid scheduling the same tree twice
    // on route entry where several React islands mount in one commit.
    if (!mounted || !root) return
    if (rendered && renderedComponent === nextComponent && sameProps(rendered, snapshot)) return
    rendered = snapshot
    renderedComponent = nextComponent
    root.render(createElement(nextComponent, snapshot))
  })
</script>

<div bind:this={host} class="contents"></div>
