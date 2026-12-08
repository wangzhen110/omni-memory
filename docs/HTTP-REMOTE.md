# 远程 HTTP、多租户网关与 Docker 入口

核心 HTTP 适配层仍然是 loopback-only：它拒绝非回环对端，防止 DNS rebinding 和误暴露。远程访问由 `scripts/http-gateway.mjs` 反向代理，支持两种模式：

- 单租户 Bearer（兼容 4.9.31 及更早部署）；
- 多租户 OAuth/OIDC（4.9.32 起）。

多租户模式不是给请求加一个租户标签：每个 tenant 必须绑定自己的 loopback upstream（各自独立 `OMNI_HOME`/`omni.db`）。网关先验 token，再由已验证 token 的 tenant 选 upstream；客户端传来的 `Authorization`、`x-omni-tenant` 等头会先被剥离。

## 单租户 Bearer

```bash
export OMNI_GATEWAY_TOKEN="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
node scripts/http-gateway.mjs
curl -H "Authorization: Bearer $OMNI_GATEWAY_TOKEN" http://127.0.0.1:7789/health
```

默认上游 `http://127.0.0.1:7788`，网关端口 7789。`/healthz` 不需要令牌，只返回网关自身存活状态；不要把它当作上游健康检查。

## 多租户 OAuth/OIDC

租户配置由 `OMNI_GATEWAY_TENANTS_FILE` 指向一个 JSON 文件：

```json
{
  "tenants": [
    {
      "id": "alpha",
      "upstream": "http://127.0.0.1:7801",
      "issuer": "https://idp.example.com",
      "jwksUri": "https://idp.example.com/.well-known/jwks.json",
      "audience": "omni-alpha",
      "requiredScope": "omni.memory",
      "tenantClaim": "tenant_id"
    },
    {
      "id": "beta",
      "upstream": "http://127.0.0.1:7802",
      "issuer": "https://idp.example.com",
      "jwksUri": "https://idp.example.com/.well-known/jwks.json",
      "audience": "omni-beta",
      "requiredScope": "omni.memory",
      "introspection": {
        "endpoint": "https://idp.example.com/oauth/introspect",
        "clientId": "omni-gateway",
        "clientSecret": "replace-with-secret"
      }
    }
  ]
}
```

启动：

```bash
OMNI_GATEWAY_TENANTS_FILE=/etc/omni/tenants.json \
OMNI_GATEWAY_AUDIT_LOG=/var/log/omni/gateway-audit.jsonl \
OMNI_GATEWAY_BIND=0.0.0.0 \
OMNI_GATEWAY_TLS_CERT=/etc/omni/tls.crt \
OMNI_GATEWAY_TLS_KEY=/etc/omni/tls.key \
node scripts/http-gateway.mjs
```

规则：

- 每个 tenant 的 `upstream` 必须是回环地址，且 origin 不能重复；两个 tenant 共用一个上游会在启动时拒绝。
- JWT 支持 RS/ES/PS 256/384/512；校验 `iss`、`aud`、`exp`、`nbf`、`iat`、`tenantClaim`、`requiredScope`。
- opaque token 走 OAuth 2.0 introspection，带 Basic client auth；结果缓存 15 秒。
- 每个 tenant 可配 `staticToken` 用于 bootstrap/测试；生产优先 JWT 或 introspection。
- issuer/JWKS/introspection 端点必须是 https；只有 loopback 测试端点允许 http。
- JWKS/IdP 故障返回 503，鉴权失败返回 401；不会降级为放行。
- 审计 JSONL 只写 tenant、subject 哈希、方法、路径、状态码、耗时；不写原始 token 或原始 subject。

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

Compose 起两个容器：`omni` 只在容器回环监听 7788；`gateway` 监听 7789 并做鉴权。不要把 7788 作为宿主机端口发布。Compose 示例仍是单租户；多租户需要为每个 tenant 起独立 `omni` 容器/`OMNI_HOME`，再把 gateway 的 `OMNI_GATEWAY_TENANTS_FILE` 指到这些 upstream。

## 边界

- 多租户隔离强度取决于“每 tenant 独立 upstream + 独立数据库”；网关的启动检查只能拒绝共享 origin，不能证明 upstream 进程内部真的用了独立 `OMNI_HOME`。
- 令牌轮换/撤销受 JWKS 5 分钟和内省 15 秒缓存影响；需要即时撤销时缩短缓存或改用短寿命 token。
- `GET /healthz` 无鉴权，仅暴露网关存活与上游 URL，不暴露记忆数据。
- 远程 TLS 证书、IdP 客户端密钥和审计日志存储仍由部署方负责；代码不伪造证书或 IdP。
