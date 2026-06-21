# BitBora — Backend API

API REST completa para a rede social dos desenvolvedores.

## Pré-requisitos

- **Node.js** 18+
- **PostgreSQL** 14+

## Setup rápido

```bash
# 1. Clone e entre na pasta
cd bitbora-backend

# 2. Instale as dependências
npm install

# 3. Configure o ambiente
cp .env.example .env
# Edite o .env com suas credenciais do PostgreSQL

# 4. Crie o banco
createdb bitbora

# 5. Rode o schema (cria todas as tabelas)
psql -d bitbora -f src/db/schema.sql

# 6. Popule com dados iniciais
psql -d bitbora -f src/db/seed.sql

# 7. Inicie o servidor
npm run dev
```

O servidor estará rodando em `http://localhost:3001`.

## Endpoints

### Auth
| Método | Rota                  | Descrição                        | Auth? |
|--------|-----------------------|----------------------------------|-------|
| POST   | /auth/register        | Cadastro (retorna access+refresh)| Não   |
| POST   | /auth/login           | Login (retorna access+refresh)   | Não   |
| POST   | /auth/refresh         | Renovar tokens (refresh rotation)| Não   |
| POST   | /auth/logout          | Revogar refresh token            | Não   |
| POST   | /auth/logout-all      | Revogar todos os dispositivos    | Sim   |
| GET    | /auth/me              | Dados do usuário logado          | Sim   |
| POST   | /auth/change-password | Trocar senha                     | Sim   |
| POST   | /auth/forgot-password | Solicitar reset por e-mail       | Não   |
| POST   | /auth/reset-password  | Redefinir senha com token        | Não   |

### OAuth (login social)
| Método | Rota                    | Descrição                          |
|--------|-------------------------|------------------------------------|
| GET    | /oauth/github           | Redireciona para login do GitHub   |
| GET    | /oauth/github/callback  | Callback — cria/vincula conta      |
| GET    | /oauth/google           | Redireciona para login do Google   |
| GET    | /oauth/google/callback  | Callback — cria/vincula conta      |

### Users
| Método | Rota        | Descrição                    | Auth?  |
|--------|-------------|------------------------------|--------|
| GET    | /users      | Listar / buscar usuários     | Sim    |
| GET    | /users/:id  | Perfil com contadores        | Sim    |
| PATCH  | /users/:id  | Editar perfil / admin edita  | Sim    |
| DELETE | /users/:id  | Excluir usuário              | Admin  |

### Posts
| Método | Rota                              | Descrição             | Auth?  |
|--------|-----------------------------------|-----------------------|--------|
| GET    | /posts                            | Feed (paginado)       | Sim    |
| GET    | /posts/:id                        | Post individual       | Sim    |
| POST   | /posts                            | Criar post            | Sim    |
| DELETE | /posts/:id                        | Excluir post          | Autor/Admin |
| POST   | /posts/:id/like                   | Curtir                | Sim    |
| DELETE | /posts/:id/like                   | Descurtir             | Sim    |
| GET    | /posts/:id/comments               | Listar comentários    | Sim    |
| POST   | /posts/:id/comments               | Comentar              | Sim    |
| DELETE | /posts/:postId/comments/:commentId| Excluir comentário    | Autor/Admin |

### Follows
| Método | Rota                       | Descrição          | Auth? |
|--------|----------------------------|--------------------|-------|
| POST   | /follows/:userId           | Seguir             | Sim   |
| DELETE | /follows/:userId           | Deixar de seguir   | Sim   |
| GET    | /follows/:userId/followers | Seguidores         | Sim   |
| GET    | /follows/:userId/following | Seguindo           | Sim   |

### Groups
| Método | Rota                  | Descrição          | Auth?  |
|--------|-----------------------|--------------------|--------|
| GET    | /groups               | Listar grupos      | Sim    |
| POST   | /groups               | Criar grupo        | Admin  |
| DELETE | /groups/:id           | Excluir grupo      | Admin  |
| POST   | /groups/:id/join      | Entrar no grupo    | Sim    |
| DELETE | /groups/:id/leave     | Sair do grupo      | Sim    |
| GET    | /groups/:id/members   | Membros do grupo   | Sim    |

### Ads
| Método | Rota       | Descrição          | Auth?  |
|--------|------------|--------------------|--------|
| GET    | /ads       | Listar anúncios    | Sim    |
| POST   | /ads       | Criar anúncio      | Admin  |
| PATCH  | /ads/:id   | Editar anúncio     | Admin  |
| DELETE | /ads/:id   | Excluir anúncio    | Admin  |

### Messages
| Método | Rota                          | Descrição              | Auth? |
|--------|-------------------------------|------------------------|-------|
| GET    | /messages/conversations       | Minhas conversas       | Sim   |
| POST   | /messages/conversations       | Criar/obter conversa   | Sim   |
| GET    | /messages/conversations/:id   | Mensagens da conversa  | Sim   |
| POST   | /messages/conversations/:id   | Enviar mensagem        | Sim   |

## Modelo de dados

```
user ──< post ──< comment
  │        └──< like
  │
  ├──< follow (follower ↔ following)
  ├──< group_member >── group
  ├──< conversation_participant >── conversation ──< message
  └──< notification
```

## Autenticação

O sistema usa **dois tokens**:

- **Access token** (JWT, curta duração — 15min por padrão): enviado no header `Authorization: Bearer <token>`. Contém `id` e `role`.
- **Refresh token** (opaco, longa duração — 30 dias por padrão): salvo no banco, usado para obter novos pares access+refresh via `POST /auth/refresh`. Rotação automática (a cada refresh, o antigo é revogado e um novo é emitido).

### Fluxo típico:
1. Login/register → recebe `accessToken` + `refreshToken`
2. Usa `accessToken` no header de cada request
3. Quando receber `401 TOKEN_EXPIRED`, chama `POST /auth/refresh` com o `refreshToken`
4. Recebe novo par de tokens; repete

### OAuth (GitHub / Google):
1. Frontend redireciona para `GET /oauth/github` ou `GET /oauth/google`
2. Usuário autoriza no provedor
3. Backend recebe o callback, cria/vincula a conta
4. Redireciona para `FRONTEND_URL/oauth/callback?accessToken=...&refreshToken=...`
5. Frontend captura os tokens da URL e salva

## Segurança

- Senhas com bcrypt (10 rounds)
- Access tokens JWT com expiração curta (15min)
- Refresh tokens opacos com rotação e revogação
- Limpeza automática de tokens expirados a cada 6h
- Permissões por role (user/admin) verificadas no servidor
- Usuários banidos não conseguem fazer login nem usar tokens
- Reset de senha com token de uso único (expira em 1h)
- Troca de senha revoga todos os refresh tokens (força re-login)
- OAuth vincula conta existente pelo e-mail (não cria duplicatas)
- E-mail de reset com template HTML branded

## Próximos passos

- [x] Passo 1: Backend + banco de dados
- [x] Passo 2: Autenticação real (JWT refresh, OAuth, reset de senha)
- [x] Passo 3: Conectar o frontend React ao backend
- [x] Passo 4: Comentários e curtidas persistentes
- [x] Passo 5: Sistema de seguidores e feed inteligente
- [x] Passo 6: Mensagens em tempo real (WebSocket)
- [x] Passo 7: Upload de mídia (Multer + Sharp)
- [x] Passo 8: Notificações em tempo real
- [x] Passo 9: Busca full-text + separação de feeds (Início/Geral)
- [x] Passo 10: Moderação e segurança (denúncias, bloqueio, rate limiting)

## Moderação

| Método | Rota | Descrição | Auth? |
|--------|------|-----------|-------|
| POST | /moderation/report | Criar denúncia | Sim |
| GET | /moderation/reports?status=pending | Fila de moderação | Admin |
| GET | /moderation/reports/counts | Contagem por status | Admin |
| PATCH | /moderation/reports/:id | Ação (dismiss/delete/ban) | Admin |
| POST | /moderation/block/:userId | Bloquear usuário | Sim |
| DELETE | /moderation/block/:userId | Desbloquear | Sim |
| GET | /moderation/blocked | Lista bloqueados | Sim |

**Rate limiting** aplicado em: login (5/5min), cadastro (3/10min), posts (10/min), likes (30/min), comentários (15/min).

## Busca

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | /search?q=term&type=all\|posts\|users\|groups | Busca em posts, usuários e grupos |

Usa ILIKE do PostgreSQL com ordenação por relevância (likes, followers). Mínimo 2 caracteres.

## Notificações

| Método | Rota | Descrição | Auth? |
|--------|------|-----------|-------|
| GET | /notifications | Lista notificações | Sim |
| GET | /notifications/unread-count | Contagem não-lidas | Sim |
| PATCH | /notifications/:id/read | Marca uma como lida | Sim |
| PATCH | /notifications/read-all | Marca todas como lidas | Sim |

Notificações são criadas automaticamente quando alguém curte seu post, comenta nele, ou começa a seguir você. Entregues via WebSocket em tempo real (evento `notification`).

## Upload de mídia

Imagens são processadas com **Sharp** (redimensionamento, compressão) e servidas como estáticos em `/uploads/`.

| Método | Rota | Descrição | Processamento |
|--------|------|-----------|---------------|
| POST | /upload/avatar | Foto de perfil | Crop 400×400, JPEG 85% |
| POST | /upload/post | Imagem de post | Max 1200px, JPEG 85% |
| POST | /upload/ad | Imagem de anúncio | Max 800px, JPEG 80% |
| DELETE | /upload/:cat/:file | Remove arquivo | Admin only |

Todas as rotas exigem auth. Envie como `multipart/form-data` com campo `file`.
Tipos aceitos: JPEG, PNG, GIF, WebP. Máximo: 5MB (configurável via `MAX_FILE_SIZE`).

## WebSocket (Mensagens em tempo real)

Conecte via `ws://localhost:3001/ws?token=<jwt_access_token>`

### Eventos do cliente → servidor:
| Tipo | Payload | Descrição |
|------|---------|-----------|
| send_message | `{ conversationId, text }` | Envia mensagem (salva no DB e retransmite) |
| typing | `{ conversationId, isTyping }` | Indica digitação (retransmite aos participantes) |

### Eventos do servidor → cliente:
| Tipo | Payload | Descrição |
|------|---------|-----------|
| new_message | `{ conversationId, message }` | Mensagem recebida |
| typing | `{ conversationId, userId, handle, isTyping }` | Alguém está digitando |
| presence | `{ userId, online, handle }` | Usuário ficou online/offline |
| online_list | `{ users: [userId, ...] }` | Lista inicial de quem está online |
