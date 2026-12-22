// The colours of Shellix's TerminalThemes.swift.
const NAMES = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow',
  'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
]

function theme(id, name, background, foreground, cursor, selectionBackground, ansi) {
  const colors = Object.fromEntries(NAMES.map((color, index) => [color, ansi[index]]))
  return { id, name, colors: { background, foreground, cursor, selectionBackground, ...colors } }
}

export const THEMES = [
  theme('shellix', 'Shellix', '#0b0c14', '#e6ecfc', '#bab3ff', '#2e3150', [
    '#1b1d2b', '#f2808f', '#8fd9a8', '#ebcb8b', '#82aaff', '#bab3ff', '#7fdbca', '#c8cee6',
    '#4b5070', '#ff9daa', '#a9ebc0', '#f5dda5', '#a0beff', '#d0caff', '#9cebdc', '#f2f5ff',
  ]),
  theme('dracula', 'Dracula', '#282a36', '#f8f8f2', '#f8f8f2', '#44475a', [
    '#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2',
    '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff',
  ]),
  theme('nord', 'Nord', '#2e3440', '#d8dee9', '#d8dee9', '#434c5e', [
    '#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0',
    '#4c566a', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4',
  ]),
  theme('solarized-dark', 'Solarized Dark', '#002b36', '#839496', '#93a1a1', '#073642', [
    '#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5',
    '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3',
  ]),
  theme('solarized-light', 'Solarized Light', '#fdf6e3', '#657b83', '#586e75', '#eee8d5', [
    '#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5',
    '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3',
  ]),
  theme('gruvbox-dark', 'Gruvbox Dark', '#282828', '#ebdbb2', '#ebdbb2', '#504945', [
    '#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984',
    '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2',
  ]),
  theme('tokyo-night', 'Tokyo Night', '#1a1b26', '#c0caf5', '#c0caf5', '#33467c', [
    '#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6',
    '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5',
  ]),
  theme('one-dark', 'One Dark', '#282c34', '#abb2bf', '#528bff', '#3e4451', [
    '#282c34', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf',
    '#5c6370', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#ffffff',
  ]),
  theme('one-light', 'One Light', '#fafafa', '#383a42', '#526fff', '#e5e5e6', [
    '#383a42', '#e45649', '#50a14f', '#c18401', '#0184bc', '#a626a4', '#0997b3', '#a0a1a7',
    '#4f525e', '#df6c75', '#3f8f3e', '#b07d1a', '#2e86c7', '#9b2d9b', '#0e8ba0', '#696c77',
  ]),
  theme('monokai', 'Monokai', '#272822', '#f8f8f2', '#f8f8f0', '#49483e', [
    '#272822', '#f92672', '#a6e22e', '#f4bf75', '#66d9ef', '#ae81ff', '#a1efe4', '#f8f8f2',
    '#75715e', '#f92672', '#a6e22e', '#f4bf75', '#66d9ef', '#ae81ff', '#a1efe4', '#f9f8f5',
  ]),
  theme('catppuccin-mocha', 'Catppuccin Mocha', '#1e1e2e', '#cdd6f4', '#f5e0dc', '#585b70', [
    '#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#bac2de',
    '#585b70', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#a6adc8',
  ]),
  theme('github-dark', 'GitHub Dark', '#0d1117', '#c9d1d9', '#58a6ff', '#1f3a5f', [
    '#484f58', '#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4',
    '#6e7681', '#ffa198', '#56d364', '#e3b341', '#79c0ff', '#d2a8ff', '#56d4dd', '#f0f6fc',
  ]),
  theme('rose-pine', 'Rosé Pine', '#191724', '#e0def4', '#524f67', '#403d52', [
    '#26233a', '#eb6f92', '#31748f', '#f6c177', '#9ccfd8', '#c4a7e7', '#ebbcba', '#e0def4',
    '#6e6a86', '#eb6f92', '#31748f', '#f6c177', '#9ccfd8', '#c4a7e7', '#ebbcba', '#e0def4',
  ]),
  theme('retro-green', 'Retro Green', '#050a05', '#33ff66', '#33ff66', '#14451f', [
    '#050a05', '#cc3333', '#33ff66', '#cccc33', '#3399cc', '#cc33cc', '#33cccc', '#b8e6b8',
    '#2e5c38', '#ff5555', '#66ff99', '#ffff66', '#66b3ff', '#ff66ff', '#66ffff', '#e6ffe6',
  ]),
]

/** An unknown id, such as the first run's "default", gives Shellix's own theme. */
export const themeById = (id) => THEMES.find((item) => item.id === id) ?? THEMES[0]
