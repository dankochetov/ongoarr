import type { Preview } from '@storybook/react-vite'
import { configure } from 'storybook/test'
import '../src/web/styles/fonts.css'
import '../src/web/styles/tokens.css'
import '../src/web/styles/base.css'

// Other programs can keep the machine busy, and a busy browser draws fewer frames. A story then waits for a visible
// result up to 5 seconds instead of the default second.
configure({ asyncUtilTimeout: 5000 })

const WIDTHS = [1440, 1280, 1024, 1023, 900, 768, 767, 375, 320]

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Theme of the page',
      toolbar: { icon: 'mirror', items: ['dark', 'light'], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'dark' },
  parameters: {
    options: { storySort: { order: ['Primitives', 'Composites', 'Screens'] } },
    viewport: {
      options: {
        ...Object.fromEntries(
          WIDTHS.map((width) => [
            `width${width}`,
            { name: `${width} px`, styles: { width: `${width}px`, height: '900px' } },
          ]),
        ),
        height1000: { name: '1440 by 1000 px', styles: { width: '1440px', height: '1000px' } },
        height640: { name: '360 by 640 px', styles: { width: '360px', height: '640px' } },
        height667: { name: '375 by 667 px', styles: { width: '375px', height: '667px' } },
        height568: { name: '320 by 568 px', styles: { width: '320px', height: '568px' } },
        width188: { name: '188 by 900 px', styles: { width: '188px', height: '900px' } },
        height844: { name: '390 by 844 px', styles: { width: '390px', height: '844px' } },
        height915: { name: '412 by 915 px', styles: { width: '412px', height: '915px' } },
        height932: { name: '430 by 932 px', styles: { width: '430px', height: '932px' } },
        height375: { name: '667 by 375 px', styles: { width: '667px', height: '375px' } },
        height350: { name: '375 by 350 px', styles: { width: '375px', height: '350px' } },
        height500: { name: '1024 by 500 px', styles: { width: '1024px', height: '500px' } },
        height600: { name: '1024 by 600 px', styles: { width: '1024px', height: '600px' } },
      },
    },
  },
  decorators: [
    (Story, context) => {
      document.documentElement.dataset.theme = context.globals.theme
      return Story()
    },
  ],
}

export default preview
