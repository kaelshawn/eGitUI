import type { JSX } from 'react'
import { CustomProvider } from 'rsuite'
import { useThemeStore } from '../stores/themeStore'
import App from '../App'

export default function AppRoot(): JSX.Element {
  const theme = useThemeStore((s) => s.theme)
  return (
    <CustomProvider theme={theme}>
      <App />
    </CustomProvider>
  )
}
