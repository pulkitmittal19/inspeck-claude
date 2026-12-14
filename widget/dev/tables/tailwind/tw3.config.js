/* Tailwind 3 for the test page: a theme of its own (plain values, no variables) and a type plugin, like a real app's. */
module.exports = {
  content: [__dirname + '/cases.html', __dirname + '/tw3.extra.html'],
  darkMode: 'class',
  theme: { extend: { colors: { brand: { 500: '#004ce6', 600: '#003bb3' } } } },
  plugins: [function ({ addComponents }) {
    addComponents({ '.heading-lg': { fontFamily: 'Inter, sans-serif', fontSize: '1.125rem', lineHeight: '1.625rem', fontWeight: '600' } })
  }],
}
