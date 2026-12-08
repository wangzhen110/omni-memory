# 远程 HTTP 与 Docker 入口

核心 HTTP 适配层仍然是 loopback-only：它拒绝非回环对端，防止 DNS rebinding 和误暴露。远程访问不通过放宽这个边界实现，而是由 `scripts/http-gateway.mjs` 做单租户反向代理：

- 监听远程接口，校验 `Authorization: Bearer <token>`；
- 把 `Host` / `Origin` 重写为回环上游，转发到本机 7788；
- 支持在网关终止 TLS，或由外层代理终止 TLS；
- 不把 `Authorization` 透传给上游，避免核心进程拿到长期令牌。

## 本机启动

```bash
export OMNI_GATEWAY_TOKEN="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
node scripts/http-gateway.mjs
curl -H "Authorization: Bearer $OMNI_GATEWAY_TOKEN" http://127.0.0.1:7789/health
```

默认上游 `http://127.0.0.1:7788`，网关端口 7789。`/healthz` 不需要令牌，只返回网关自身存活状态；不要把它当作上游健康检查。

## 远程绑定

远程绑定必须显式给 TLS 证书，否则网关拒绝启动：

```bash
OMNI_GATEWAY_BIND=0.0.0.0 \
OMNI_GATEWAY_TLS_CERT=/path/tls.crt \
OMNI_GATEWAY_TLS_KEY=/path/tls.key \
OMNI_GATEWAY_TOKEN=... \
node scripts/http-gateway.mjs
```

只有在外层反向代理已经终止 TLS 时，才设置 `OMNI_GATEWAY_INSECURE=1`。令牌也可以放文件，避免出现在进程环境：

```bash
OMNI_GATEWAY_TOKEN_FILE=/run/secrets/omni-gateway-token node scripts/http-gateway.mjs
```

## Docker Compose

```bash
cp .env.http.example .env.http
# 生成 64 位十六进制令牌，填入 .env.http
# 把 tls.crt / tls.key 放进 ./certs
docker compose -f docker-compose.http.yml --env-file .env.http up -d --build
```

Compose 起两个容器：`omni` 只在容器回环监听 7788；`gateway` 监听 7789 并做 Bearer 鉴权。不要把 7788 作为宿主机端口发布。

## 边界

- 这是**单租户**鉴权，不是多用户/多租户授权；所有持有令牌的客户端共享同一记忆库。
- 令牌轮换需要重启网关；没有内置 OAuth/OIDC。
- `GET /healthz` 无鉴权，仅暴露网关存活与上游 URL，不暴露记忆数据。
- 远程 TLS 证书、令牌托管和审计日志仍由部署方负责；这三项不会被代码伪装成已完成。
