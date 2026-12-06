set -e
command -v node >/dev/null || { curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null; sudo apt-get install -y nodejs >/dev/null; }
node -v
curl -fsSL https://mekodata.ai/install.sh | sh -s -- --no-service --non-interactive >/dev/null 2>&1
export PATH="$HOME/.local/bin:$PATH"
meko --version
meko start >/dev/null 2>&1
for i in $(seq 1 60); do meko status 2>&1 | grep -qiE 'engine.*ready' && break; sleep 2; done
export MEKO_API_KEY=$(meko token)
node backfill.mjs
du -sh ~/.meko
tar czf out/meko-home.tgz -C ~ .meko
ls -la out
