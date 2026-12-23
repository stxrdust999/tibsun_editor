---
status: accepted
date: 2026-12-23
decision-makers: "Equipe tibsun_editor"
---

# Adotar Architecture Decision Records

## Contexto e Declaração do Problema

Em um projeto desktop multi-camadas como o `tibsun_editor` — que combina parsers binários em Rust para formatos legados da Westwood Studios, um motor de modificação com VFS em camadas, CLI e interface rica em React/TypeScript via Tauri v2 — decisões arquiteturais costumam se perder em conversas ou código implícito. Sem um registro formal e versionado no repositório, novos contribuidores (humanos ou agentes de código) enfrentam dificuldades para:

- Distinguir padrões intencionais de detalhes incidentais de implementação;
- Saber se uma decisão anterior continua vigente ou foi substituída;
- Evitar rediscutir escolhas estruturais já avaliadas com seus respectivos tradeoffs.

Precisamos de um mecanismo leve, versionado junto ao código-fonte e auto-contido para registrar decisões arquiteturais.

## Decisão

Adotar **Architecture Decision Records (ADRs)** no formato **MADR 4.0** (estendido com plano de implementação e critérios verificáveis), armazenados em `docs/adr/`.

Convenções adotadas:
- Um ADR por arquivo, numerado sequencialmente em `docs/adr/NNNN-titulo-com-hifens.md`;
- Texto em português (`pt-BR`), usando inglês apenas para identificadores e termos técnicos;
- Novos ADRs começam como `proposed` (exceto decisões fundacionais já aprovadas no bootstrap do projeto, que entram como `accepted`) e evoluem para `accepted`, `rejected`, `deprecated` ou `superseded`;
- ADRs substituídos devem manter referência bidirecional (`superseded by` no antigo e referência ao anterior no novo);
- Todo ADR deve ser auto-contido e incluir caminhos afetados, padrões a seguir/evitar e critérios de verificação testáveis para orientar tanto humanos quanto agentes.

### Não-Objetivos

- Não substituir documentação de API ou DocBlocks no código-fonte;
- Não registrar correções pontuais de bug, ajustes cosméticos ou escolhas rotineiras já cobertas por um ADR existente.

## Consequências

* Bom, porque decisões arquiteturais ficam versionadas no Git ao lado do código que governam;
* Bom, porque agentes e desenvolvedores conseguem consultar o "porquê" antes de alterar módulos críticos;
* Bom, porque evita regressões conceituais e retrabalho em decisões já consolidadas;
* Ruim, porque exige disciplina para criar ou atualizar ADRs sempre que uma decisão estrutural mudar;
* Neutro, porque requer manutenção periódica do índice em `docs/adr/README.md`.

## Alternativas Consideradas

* **Sem registro formal (apenas código e histórico de commits):** rejeitada porque o contexto das alternativas descartadas se perde rapidamente e commits não oferecem visão consolidada das decisões vigentes.
* **Documentação externa (Wiki/Notion):** rejeitada porque dessincroniza do repositório, não acompanha branches/PRs e não é acessível diretamente por agentes no workspace local.
* **RFCs formais extensas:** rejeitadas por excesso de cerimônia para a maioria das decisões; o formato MADR 4.0 já permite detalhamento profundo quando necessário.

## Plano de Implementação

* **Caminhos afetados**: `docs/adr/README.md`, `docs/adr/0001-adopt-architecture-decision-records.md` e futuros arquivos `docs/adr/NNNN-*.md`.
* **Dependências**: nenhuma dependência de runtime; geração assistida pelos scripts da skill `adr-skill`.
* **Padrões a seguir**: manter numeração sequencial com 4 dígitos, front matter YAML com `status`, `date` e `decision-makers`, e referenciar `ADR-NNNN` nos pontos de entrada do código quando aplicável.
* **Padrões a evitar**: não deixar seções com texto placeholder nem alterar decisões aceitas silenciosamente sem novo ADR ou atualização explícita de status.

### Verificação

- [x] Diretório `docs/adr/` criado com índice `docs/adr/README.md` atualizado.
- [x] `0001-adopt-architecture-decision-records.md` presente em `pt-BR` com status `accepted` e sem placeholders.
- [ ] Todo novo módulo arquitetural ou mudança em decisão pré-existente referencia ou cria seu respectivo ADR em `docs/adr/`.

## Mais Informações

* MADR (Markdown Any Decision Records): <https://adr.github.io/madr/>
* Michael Nygard, "Documenting Architecture Decisions": <https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions>
