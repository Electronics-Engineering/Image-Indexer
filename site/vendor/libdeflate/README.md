# libdeflate, compiled to WebAssembly

It compresses the PNG files. A browser's own compressor has no setting for the level and stops at zlib's level 6;
libdeflate goes up to level 12. On an oscilloscope screen of 800x480 pixels that made the file 16% smaller.

It is copied here instead of loaded from somewhere else, so that the page needs no other server.

| | |
|---|---|
| package | `libdeflate` 0.1.0, <https://codeberg.org/EvanHahn/libdeflate.js> |
| licence | MIT, see `LICENSE.txt` |
| packed file | <https://registry.npmjs.org/libdeflate/-/libdeflate-0.1.0.tgz> |
| its sha512 | `HubE+lY04UnnaAjH32SiToef3s/JJ6yApb+QTjY/3BfSlY8AqAjcUga9NTIJZ4NzKU2sKttCefBu3T3toLXCfQ==` |

`libdeflate.wasm.mjs` is the published file, byte for byte. `index.js` differs in one line: it looks for that file in
its own folder instead of in `dist/`.
