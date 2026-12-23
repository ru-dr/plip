#!/usr/bin/env bash
# Installs every logger and builds every bench program.
# Needs: node, go, cargo, java + javac (17+), python3 (3.13+), curl.
set -euo pipefail
cd "$(dirname "$0")"

echo "== plip (local build)"
(cd ../packages/npm && bun install --frozen-lockfile && bun run build)

echo "== Node.js"
(cd node && npm install --no-audit --no-fund)

echo "== Go"
(cd go && go build -o bench .)

echo "== Rust"
(cd rust && cargo build --release)

echo "== Python"
(cd python && python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt)

echo "== Java"
M=https://repo1.maven.org/maven2
fetch() { curl -sfL -o "java/$1/$(basename "$2")" "$M/$2"; }
fetch lib-logback org/slf4j/slf4j-api/2.0.20/slf4j-api-2.0.20.jar
fetch lib-logback ch/qos/logback/logback-classic/1.5.32/logback-classic-1.5.32.jar
fetch lib-logback ch/qos/logback/logback-core/1.5.32/logback-core-1.5.32.jar
fetch lib-logback net/logstash/logback/logstash-logback-encoder/8.1/logstash-logback-encoder-8.1.jar
fetch lib-logback com/fasterxml/jackson/core/jackson-core/2.23.1/jackson-core-2.23.1.jar
fetch lib-logback com/fasterxml/jackson/core/jackson-databind/2.23.1/jackson-databind-2.23.1.jar
fetch lib-logback com/fasterxml/jackson/core/jackson-annotations/2.23/jackson-annotations-2.23.jar
fetch lib-log4j2 org/slf4j/slf4j-api/2.0.20/slf4j-api-2.0.20.jar
for a in log4j-api log4j-core log4j-layout-template-json log4j-slf4j2-impl; do
  fetch lib-log4j2 "org/apache/logging/log4j/$a/2.26.1/$a-2.26.1.jar"
done
(cd java && mkdir -p out && javac -d out -cp lib-logback/slf4j-api-2.0.20.jar Bench.java)

echo "== Dummy apps"
(cd app && GOBIN="$PWD/bin" go install github.com/codesenberg/bombardier@v1.2.6)
(cd app/node && ln -sfn ../../node/node_modules node_modules)
(cd app/go && go build -o app .)
(cd app/rust && cargo build --release)
(cd app/java && mkdir -p out && javac -d out -cp "$(ls ../../java/lib-logback/*.jar | tr '\n' ':')" App.java)

echo "done. run: python3 run.py && python3 app/run_app.py"
