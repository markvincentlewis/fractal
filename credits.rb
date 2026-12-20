# Writes THIRD-PARTY.txt: the licences of everything built into Fractal.
# Run in this folder after "cargo fetch": ruby credits.rb
require 'json'
targets = %w[aarch64-apple-darwin x86_64-apple-darwin x86_64-pc-windows-msvc]
used = {}
targets.each do |t|
  meta = JSON.parse(`cargo metadata --format-version 1 --locked --manifest-path src-tauri/Cargo.toml --filter-platform #{t}`)
  abort 'cargo metadata failed' unless $?.success?
  nodes = meta['resolve']['nodes'].to_h { |n| [n['id'], n] }; names = meta['packages'].to_h { |p| [p['id'], p] }
  todo = [meta['resolve']['root']]; seen = {}
  while (id = todo.pop)
    next if seen[id]; seen[id] = true
    # Only what ends up in the program: not build tools or test helpers.
    nodes[id]['deps'].each { |d| todo << d['pkg'] if d['dep_kinds'].any? { |k| k['kind'].nil? } }
    used[id] = names[id] unless id == meta['resolve']['root']
  end
end
texts = Hash.new { |h, k| h[k] = [] }; bare = []
used.values.sort_by { |p| [p['name'], p['version']] }.each do |p|
  name = "#{p['name']} #{p['version']}"; dir = File.dirname(p['manifest_path'])
  files = Dir.children(dir).grep(/\A(licen[cs]e|copying|notice|copyright)/i).map { |f| File.join(dir, f) }
  files = files.flat_map { |f| File.directory?(f) ? Dir[File.join(f, '*')] : [f] }.select { |f| File.file?(f) }
  files.empty? ? bare << "#{name} (#{p['license']}) #{p['repository']}" : files.each { |f| texts[File.read(f, encoding: 'UTF-8').scrub.gsub("\r\n", "\n").strip] << name }
end
pdfjs = File.read('ui/pdf.min.js', encoding: 'UTF-8')[/Copyright \d+ Mozilla Foundation/]
out = +"Fractal is built with the open-source software below. Thank you to everyone who made it.\n\n"
out << "PDF.js 3.11.174, #{pdfjs}, Apache License 2.0 (full text below)\nhttps://mozilla.github.io/pdf.js/\n\n"
out << "These name their licence but do not include its text:\n" << bare.map { |b| "  #{b}\n" }.join << "\n" unless bare.empty?
texts.sort_by { |_, who| who.first }.each { |text, who| out << '=' * 72 << "\n" << who.uniq.join(', ') << "\n" << '-' * 72 << "\n" << text << "\n\n" }
abort 'no Apache text for PDF.js' unless texts.keys.any? { |t| t.include?('Apache License') && t.include?('TERMS AND CONDITIONS') }
File.write('THIRD-PARTY.txt', out); puts "#{used.size} parts, #{texts.size} licence texts, #{bare.size} without text, #{out.bytesize / 1024} KB"
