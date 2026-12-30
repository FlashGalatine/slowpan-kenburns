# Third-party notices

SlowPan uses the [MIT license](LICENSE). The source archive includes the
package manifest and lockfile. npm installs the packages separately.

## Standalone server

The Node server depends on [ws](https://github.com/websockets/ws) (MIT).
The Streamer.bot setup uses the host application's HTTP and WebSocket
servers and requires no npm installation.

### ws license

```text
Copyright (c) 2011 Einar Otto Stangvik <einaros@gmail.com>
Copyright (c) 2013 Arnout Kazemier and contributors
Copyright (c) 2016 Luigi Pinca and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Development and testing

[playwright-core](https://github.com/microsoft/playwright) is a development-only
dependency under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).
Copyright © Microsoft Corporation. It includes code derived from
[Puppeteer](https://github.com/puppeteer/puppeteer) under the same license.
See `LICENSE`, `NOTICE` and `ThirdPartyNotices.txt` in the installed
`node_modules/playwright-core/` directory. The source archive contains no
browser binaries.

## Images and documentation

The six [sample backgrounds](collections/sample/README.md) are procedural
artwork created for SlowPan and dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The [setup guide](docs/STREAMERBOT.md) includes screenshots of the
third-party [Streamer.bot](https://streamer.bot/) application. Its interface
and marks belong to their respective owners. The sample artwork dedication
does not cover those screenshots. Streamer.bot and OBS are separate
applications.
