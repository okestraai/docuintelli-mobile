import React from 'react';
import renderer, { act } from 'react-test-renderer';
import ChatMarkdown, { chatMarkdownParser, MAX_MARKDOWN_CHARS } from './ChatMarkdown';

const allText = (tree: any): string =>
  tree.root
    .findAll((n: any) => typeof n.props.children === 'string')
    .map((n: any) => n.props.children)
    .join('');

async function render(content: string) {
  let tree!: any;
  await act(async () => {
    tree = renderer.create(<ChatMarkdown content={content} />);
  });
  return tree;
}

describe('ChatMarkdown', () => {
  it('renders an AI answer as markdown (bold, list)', async () => {
    const tree = await render('**Renewal** due:\n\n- 2027-03-15');
    expect(allText(tree)).toContain('Renewal');
    expect(allText(tree)).toContain('2027-03-15');
  });

  it('uses one parser with smart quotes, linkify and HTML off (the quadratic paths in markdown-it 10)', () => {
    expect(chatMarkdownParser.options.typographer).toBe(false);
    expect(chatMarkdownParser.options.linkify).toBe(false);
    expect(chatMarkdownParser.options.html).toBe(false);
    // straight quotes stay straight: typographer is what rewrote them
    expect(chatMarkdownParser.renderInline('"quoted"')).toBe('&quot;quoted&quot;');
  });

  it('parses adversarial quote and link runs quickly', () => {
    const quotes = '"a '.repeat(20000) + "'b ".repeat(20000);
    const links = 'mailto:x@y.z '.repeat(5000) + 'https://a.b/ '.repeat(5000);
    const t0 = Date.now();
    chatMarkdownParser.parse(quotes, {});
    chatMarkdownParser.parse(links, {});
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('shows text over the cap as plain text instead of parsing it', async () => {
    const long = '*x* '.repeat(MAX_MARKDOWN_CHARS / 4 + 10);
    const tree = await render(long);
    expect(tree.root.findAll((n: any) => n.props.children === long).length).toBeGreaterThan(0);
    expect(tree.root.findAll((n: any) => n.props.markdownit !== undefined)).toHaveLength(0); // no markdown pass
  });
});
