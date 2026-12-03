# tienghan

코드를 수정하기 전에 [프로젝트 작업 규칙](AGENTS.md)을 확인하세요.

## Netlify 배포

GitHub 저장소를 Netlify에 연결하고 다음 값을 사용하세요.

| 설정 | 값 |
| --- | --- |
| Build command | `npm run build` |
| Publish directory | `dist` |

## 어휘 데이터

[src/data/vocabulary.csv](src/data/vocabulary.csv)는 어휘 학습에 사용하는 UTF-8 CSV입니다. Excel에서 편집한 경우 CSV UTF-8 형식으로 저장하세요. 열 제목과 기존 번호는 유지하고 새 어휘에는 고유한 번호를 부여하세요. 학습 기록은 번호에 연결됩니다.

| 열 | 값 |
| --- | --- |
| `id` | 고유 번호 |
| `word` | 한국어 단어 |
| `meaning` | 베트남어 뜻 |
| `pos` | `noun`, `verb`, `adjective`, `adverb` 등 |
| `level` | `I` 또는 `II` |
| `topic` | `study`, `daily`, `travel` 등 |
| `example` | 한국어 연어 또는 예문 |
| `translation` | 예문의 베트남어 번역 |

쉼표나 줄바꿈이 포함된 값은 큰따옴표로 감싸세요. 새 품사나 주제 코드를 추가하는 경우 `src/main.js`의 `dictionary`에서 한국어·베트남어 표시 이름을 지정할 수 있습니다. 샘플의 수준 표기는 연습용입니다.
