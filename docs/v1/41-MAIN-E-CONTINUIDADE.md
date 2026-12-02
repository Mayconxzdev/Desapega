# Consolidação em main e recuperação pré-envio — 02/12/2026

A main remota recebeu o PR #14 por merge commit 1293fde9c1e2e559e2e627742b6ada3804e3d285. O merge inclui as três fundações V1, fix/companion-operation-integrity, hybrid-3-resilience e a auditoria anterior. Sem force push. O CI remoto estava em andamento na hora do merge; regressão local integral do código e029311 já aprovada.

## Evidência da base consolidada
- Windows: 495/495 testes JavaScript em 139 arquivos, zero falhas, skips e cancelamentos; 778218,9185 ms, TAP em %TEMP%/desapega-v1-hybrid-regression-2.tap.
- Python: 3/3; Rust: 3/3; auditoria npm de produção raiz/frontend: zero vulnerabilidades reportadas.
- Instalador candidato anterior: Desapega-V1-QA-20261202-113317-candidate.exe (42214900 bytes), SHA-256 FD3B3098E8EB4B1742B62EB9C273A54773C294A89075FFE8924DB813CBD31484; 2629/2629 hashes conferidos, smoke UI/MCP aprovado, sem assinatura. Corresponde ao código anterior à correção de continuidade abaixo.
- OpenClaw e Core Linux aprovados no CI do PR; CI Windows ainda em curso na última consulta.

## Continuidade adicional
A fila pode reativar a mesma intenção de publicação quando a autorização volta, somente se todas as tentativas anteriores possuírem prova local explícita de rejeição antes do transporte. O Store recusa qualquer commit anterior, restrição externa, evidência legada ambígua ou outro job de publicação não cancelado. A promoção exige as permissões atuais, homologação, conta conectada e produto não pausado/vendido. Não executa efeitos comerciais durante a promoção. Testes de regressão específicos e integração OLX/continuidade: 19/19. A regressão integral de 495 refere-se à base anterior; não é declarada como reexecução integral desta nova correção.

## Divergências preservadas
O checkout original em MIND/desapega possui main local 14f09e3, três commits exclusivos (805ec89, dd1489a, 14f09e3), AGENTS.md modificado e .serena/ não rastreada. Não foram sobrescritos, nem publicados automaticamente. Esses commits incluem autorização baseada apenas em modo live e conta conectada, renovação automática de grants e reconciliação insuficiente por título/preço; não são equivalentes aos contratos vigentes. A main remota é a referência consolidada de código validado. Branches Dependabot não foram incorporadas em bloco. Não houve novas branches remotas.

## Limites
Conta comercial real, instalação no computador de destino, OpenClaw/OmniRoute produtivos e homologação C01–C06/D01–D04 continuam pendentes. Nenhuma autorização externa foi fabricada, renovada ou presumida.
