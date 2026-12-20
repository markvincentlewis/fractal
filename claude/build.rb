# Writes claude/fractal.html, the whole reader as one page for Claude, from the app's own code.
# Run in this folder's parent: ruby claude/build.rb
ui = ->(f) { File.read("ui/#{f}", encoding: 'UTF-8') }
own = ->(f) { File.read("claude/#{f}", encoding: 'UTF-8') }
html = ui['index.html']
swap = ->(from, to) { html.scan(from).size == 1 or abort "claude/build.rb: expected once: #{from}"; html = html.sub(from) { to } }
css = ui['style.css'].gsub(/^header/, 'claude-header').gsub(/,header /, ',claude-header ')
swap['<title>Fractal</title>', %(<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Fractal</title>\n<meta name="claude:search" content="A reader that explains every technical word. Open academic PDFs or paste in text, have Claude define the terms, then hold Control and point at a word to read its meaning in a small popup. Words inside popups can be defined too, and popups can elaborate, give an example or draw a diagram. Tabs and definitions save together as a session. Quiet grey, one white page, yellow highlights. Also: paper reader, glossary, jargon explainer, PDF viewer.">)]
swap['<link rel="stylesheet" href="style.css">', "<style>\n#{css.strip}\n#{own['page.css']}</style>"]
swap['<header data-tauri-drag-region>', '<claude-header>']; swap['</header>', '</claude-header>']
swap[' data-tauri-drag-region ', ' ']
swap['<button id="model" title="Settings">Choose a model</button>', %(<button id="session" popovertarget="menu">Session</button>\n  <button id="model" hidden></button>)]
swap['<dialog id="set"', <<~H.strip]
  <div id="menu" popover>
    <button value="choose">Open&hellip;</button><button value="save">Save session</button><button value="session">New session</button><button value="reopen">Reopen closed tab</button>
  </div>
  <input id="pickfile" type="file" accept=".pdf,.fractal,.json,application/pdf" multiple hidden>
  <dialog id="ask" aria-label="Save changes?">
    <p>Save changes to this session? Text and definitions you haven&rsquo;t saved will be lost.</p>
    <div><button value="cancel">Cancel</button><button value="discard">Don&rsquo;t save</button><button value="save">Save</button></div>
  </dialog>
  <dialog id="set"
H
swap['<script src="pdf.min.js"></script>', '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>']
{ 'sample.js' => ui['sample.js'], 'session.js' => ui['session.js'], 'bridge.js' => "const $ = id => document.getElementById(id);\n" + own['bridge.js'], 'app.js' => ui['app.js'].sub("const $ = id => document.getElementById(id), view =", 'const view =') }.each do |f, js|
  abort "claude/build.rb: #{f} would end its script early" if js =~ %r{</script}i
  swap[%(<script src="#{f}"></script>), "<script>\n#{js.strip}\n</script>"]
end
abort 'claude/build.rb: the app still defines $' if html.scan('const $ =').size != 1
File.write('claude/fractal.html', html); puts "claude/fractal.html, #{html.bytesize / 1024} KB"
