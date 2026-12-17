/**
 * Runtime types for the Host's shared client module table.
 *
 * `@deepseek-ai/dsh-client-ui-primitives` is not a dependency of this package.
 * The Host serves it as an `immediately` client row (`dsh.client.immediately`
 * in its package.json, prefetched at stage one) and the browser bundle resolves
 * the id through `window.__ModuleLoader__`; `scripts/build.mjs` keeps it
 * external and `dsh.client.external` declares the edge, exactly as host
 * packages such as `dsh-client-ui-subagent` do with `dsh.client.inject`.
 * Only the pieces this package renders are declared here.
 */
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  type ComponentType<P> = import('react').ComponentType<P>
  type ReactNode = import('react').ReactNode
  type ButtonHTMLAttributes<T> = import('react').ButtonHTMLAttributes<T>

  export interface HostModalProps {
    open: boolean
    onClose: () => void
    title: string
    closeLabel: string
    description?: string
    children?: ReactNode
    footer?: ReactNode
  }

  export interface HostButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'ghost' | 'outline' | 'toolbar'
    size?: 'md' | 'sm'
  }

  export const Modal: ComponentType<HostModalProps>
  export const Button: ComponentType<HostButtonProps>
}
