-- ============================================================
-- BitBora — Dados iniciais (seed)
-- Senhas: "user123" para todos
-- O admin será o primeiro a cadastrar com CPF 06097533390
-- Execute: psql -d bitbora -f src/db/seed.sql
-- ============================================================

-- Usuários de exemplo
INSERT INTO "user" (id, name, handle, email, cpf, password, role, seed, verified, bio) VALUES
  ('a0000000-0000-0000-0000-000000000002', 'Sarah Miller',  'sarah_m',      'sarah@bitbora.dev', '',  '$2b$10$F8j5A2yp0ftODIq2rKOj7uetBfd1bo0gvYVOBdhWWA797hG6CqLyW', 'user',  0, FALSE, 'Distributed Systems enthusiast.'),
  ('a0000000-0000-0000-0000-000000000003', 'Marcus Chen',   'mchen',        'marcus@bitbora.dev', '', '$2b$10$F8j5A2yp0ftODIq2rKOj7uetBfd1bo0gvYVOBdhWWA797hG6CqLyW', 'user',  1, FALSE, 'Backend dev. Rust + Go.'),
  ('a0000000-0000-0000-0000-000000000004', 'Maya Wu',       'maya_w',       'maya@bitbora.dev', '',   '$2b$10$F8j5A2yp0ftODIq2rKOj7uetBfd1bo0gvYVOBdhWWA797hG6CqLyW', 'user',  3, FALSE, 'UI/UX & creative coding.')
ON CONFLICT (id) DO NOTHING;

-- Posts
INSERT INTO post (user_id, text, tags, announcement) VALUES
  ('a0000000-0000-0000-0000-000000000002', 'Finalmente mapeei a nova arquitetura de microserviços pro update do Bora-Core. A escalabilidade tá ficando sólida. 🚀', '["rustlang","microservices"]', FALSE),
  ('a0000000-0000-0000-0000-000000000004', 'Novo design system de dashboard pro ecossistema BitBora. Foco em exibição de informação de alta densidade, sem a poluição visual. 🚀', '["design","dashboard"]', FALSE);

-- Grupos
INSERT INTO "group" (name, description, created_by) VALUES
  ('Rust Devs',            'Linguagem Rust e WebAssembly.',         'a0000000-0000-0000-0000-000000000002'),
  ('WebAssembly Masters',  'Otimização de performance web.',        'a0000000-0000-0000-0000-000000000002');

-- Membros dos grupos
INSERT INTO group_member (group_id, user_id, role)
  SELECT g.id, 'a0000000-0000-0000-0000-000000000002', 'admin'
  FROM "group" g;

-- Anúncio
INSERT INTO ad (title, body, created_by) VALUES
  ('Level Up Your Skills', 'Explore os cursos do BitBora e acelere sua carreira.', 'a0000000-0000-0000-0000-000000000002');

-- Follows de exemplo
INSERT INTO follow (follower_id, following_id) VALUES
  ('a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000002');
