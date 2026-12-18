/**
 * Type surface for the Host-provided `react-dom`.
 *
 * `@deepseek-ai/dsh-client-ui-react` publishes the `react-dom` module id to the
 * browser module table (the same row that provides `react`), and
 * `scripts/build.mjs` keeps it external. This package has no `@types/react-dom`
 * dependency, so only the members it renders are declared here.
 */
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react'

  export function createPortal(
    children: ReactNode,
    container: Element | DocumentFragment,
    key?: string | null,
  ): ReactPortal
}
