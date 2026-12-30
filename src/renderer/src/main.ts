import { app } from './ui/app'
import { menuScreen } from './ui/menu'

async function boot(): Promise<void> {
  await app.init()
  // acesso para depuração pelo DevTools
  ;(window as unknown as { __cranko: typeof app }).__cranko = app
  app.show(menuScreen())
  void window.cranko.checkUpdate()
  // pré-carrega a biblioteca em segundo plano
  void app.refreshSongs().catch((e) => console.error(e))
}

void boot()
