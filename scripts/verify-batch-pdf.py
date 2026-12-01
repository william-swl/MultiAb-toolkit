"""Check extractable text in the five-page browser acceptance PDF using Poppler."""

import argparse
import subprocess


EXPECTED = (
    ('Structure overview',),
    ('中文样本甲', 'VHH.a(1)'),
    ('错误样本', 'VH-CH1|VG-CG', 'Unsupported domain type: VG', 'error'),
    ('中文样本丙',),
    ('Errors and warnings', '1 errors'),
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf')
    args = parser.parse_args()
    document = subprocess.check_output(['pdftotext', '-enc', 'UTF-8', args.pdf, '-'], encoding='utf-8')
    pages = document.removesuffix('\f').split('\f')
    if len(pages) != len(EXPECTED):
        parser.exit(1, f'Expected five PDF pages, found {len(pages)}.\n')
    for index, (page, expected) in enumerate(zip(pages, EXPECTED), start=1):
        actual = ''.join(page.split())
        for label in expected:
            if ''.join(label.split()) not in actual:
                parser.exit(1, f'Missing extractable text on page {index}: {label!r}\n')
    print('Browser PDF: five pages with ordered IDs, structure text and error details.')


if __name__ == '__main__':
    main()
