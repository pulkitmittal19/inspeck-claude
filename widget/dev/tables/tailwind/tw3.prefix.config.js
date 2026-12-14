/* The same, with a prefix and `important` set to a selector: classes read tw-bg-brand-500, rules #app .tw-…. */
module.exports = { ...require('./tw3.config.js'), content: [__dirname + '/tw3.extra.html'], prefix: 'tw-', important: '#app', corePlugins: { preflight: false } }
