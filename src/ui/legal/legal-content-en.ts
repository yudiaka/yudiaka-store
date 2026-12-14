/**
 * English translations of the legal texts in `legal-content.ts`.
 *
 * ⛔ The Hebrew documents are the binding version. Every English page says so
 * and links to the Hebrew original. When a Hebrew text changes, update the
 * matching text here (and its `updated` date) in the same commit.
 */
import type { LegalDoc } from '@/ui/legal/legal-content';

const BUSINESS = 'Yehudale Yudiaka';
const CONTACT_HOURS = 'Sunday–Thursday, 14:00–17:00 (Israel time)';
const CONTACT_LINE =
  'Phone: [+972-52-766-5466](tel:+972527665466) · Email: [yudiaka@yudiaka.com](mailto:yudiaka@yudiaka.com)';
const ADDRESS = '1 HaRav Aryeh Goldknopf St., Ramat Shlomo, Jerusalem 9743302, Israel';

export const TERMS_EN: LegalDoc = {
  slug: 'terms',
  title: 'Terms of use',
  description: `Terms and conditions of use of the ${BUSINESS} website.`,
  updated: '10.12.2026',
  sections: [
    {
      heading: '1. General',
      blocks: [
        {
          type: 'ol',
          items: [
            `The website "${BUSINESS}" (the "Website") is operated by the business trading as ${BUSINESS}, exempt dealer (osek patur) no. 213396294, at ${ADDRESS} (the "Business"), and is used to purchase Judaica, STaM, ritual items, works on parchment and concrete pieces (the "Products").`,
            'Placing an order on the Website constitutes acceptance of these Terms. These Terms are a binding agreement between the customer and the Business.',
            'These Terms apply equally to all users.',
            'The Business may update these Terms from time to time. Each order is governed by the Terms in force when it was placed.',
          ],
        },
      ],
    },
    {
      heading: '2. Purchase and payment',
      blocks: [
        {
          type: 'ol',
          items: [
            'Payment on the Website is made by credit card or Bit. An order is confirmed once the payment is approved through the chosen method.',
            'Before the order is completed, the shipping fee and the total price payable are shown, including any mandatory charge that applies to the transaction. As long as the Business is registered as an exempt dealer, no VAT is charged on its exempt transactions.',
            'The Business may update product prices from time to time. The binding price is the price shown when the order was placed.',
            'After payment is received, a receipt is sent to the email address provided. No later than the time of delivery, the customer will receive a written document with the details of the Business and the product, the price and payment terms, how to cancel, the manufacturer and country of manufacture, the warranty details and the other terms of the transaction.',
          ],
        },
      ],
    },
    {
      heading: '3. Custom-made works',
      blocks: [
        {
          type: 'ol',
          items: [
            'Personalized works – writing on parchment, a portrait on parchment, a text or a dedication – are made according to the details the customer provides. The customer is responsible for the accuracy of those details (names, wording, spelling and dates).',
            'Before work begins, a sketch is sent to the customer for approval. Work starts only after the customer approves it.',
            'Every handmade work is unique, and there may be slight differences between the finished work and the photos and the sketch.',
          ],
        },
      ],
    },
    {
      heading: '4. Product photos and availability',
      blocks: [
        {
          type: 'p',
          text: 'The photos on the Website, including photos showing a work hanging in a home, are for illustration only. The actual size, frame and colors may differ from what appears in the photo; the details on the product page and in these Terms are what count. The work "HaEsh Sheli" (My Fire): 17.5×17.5 cm, supplied framed.',
        },
        {
          type: 'p',
          text: 'Handmade products are not always in stock. If an ordered product is not available, we will contact you and offer to make it specially or to supply an alternative. If you do not want the alternative, you will not be charged, and if you have already paid you will receive a full refund.',
        },
      ],
    },
    {
      heading: '5. Shipping and self-pickup',
      blocks: [
        {
          type: 'ol',
          items: [
            'Home delivery within Israel is made within up to 10 business days, in areas where the courier company operates. For custom-made works, the preparation time agreed in advance is added.',
            'Shipping abroad is possible. Please say so when ordering; the shipping time and cost will be agreed with the customer before the order and payment are confirmed.',
            'You can collect your order yourself, free of charge, by appointment in Ramat Shlomo, Jerusalem.',
            'If there is a delay, we will update the customer. The customer\'s rights in the event of non-delivery on time are preserved under the law.',
            'If the customer asked for the delivery to be left at the door or elsewhere without handing it over in person, delivery is made as arranged with the customer, subject to the customer\'s rights under the law.',
          ],
        },
      ],
    },
    {
      heading: '6. Cancellations and returns',
      blocks: [
        {
          type: 'p',
          text: 'Cancellations, product returns and refunds are handled in accordance with the Israeli Consumer Protection Law, 5741–1981, as set out on the [Shipping and returns](/shipping-returns) page. The cancellation notice form is on the [Cancel a purchase](/cancel) page. The exception for a product made specially for the customer applies to cancellation due to a change of mind, subject to the law.',
        },
      ],
    },
    {
      heading: '7. Warranty and non-conformity',
      blocks: [
        {
          type: 'p',
          text: 'In the event of a defect or non-conformity, please contact customer service as soon as possible after discovering it and give details that will help locate the order. Requests are handled, and the remedies available to the customer are provided, in accordance with the law. Damage caused by use that does not follow the instructions for use will be considered according to the circumstances and the applicable law.',
        },
      ],
    },
    {
      heading: '8. Privacy and information security',
      blocks: [
        {
          type: 'p',
          text: 'The use of personal information in the course of the Website\'s activity is described in the [Privacy policy](/privacy).',
        },
      ],
    },
    {
      heading: '9. Intellectual property',
      blocks: [
        {
          type: 'p',
          text: 'All rights in the Website\'s content – the works, designs, photos, texts and logo – are reserved to the Business. They may not be copied, reproduced, distributed or used commercially without prior written permission.',
        },
      ],
    },
    {
      heading: '10. Governing law and jurisdiction',
      blocks: [
        {
          type: 'p',
          text: 'These Terms are governed solely by the laws of the State of Israel. The place of jurisdiction will be determined in accordance with the law.',
        },
      ],
    },
    {
      heading: '11. Customer service',
      blocks: [
        { type: 'p', text: CONTACT_HOURS },
        { type: 'p', text: CONTACT_LINE },
      ],
    },
  ],
};

export const PRIVACY_EN: LegalDoc = {
  slug: 'privacy',
  title: 'Privacy policy',
  description: `${BUSINESS} privacy policy: what information is collected, how it is used and your rights.`,
  updated: '4.12.2026',
  intro: [
    {
      type: 'p',
      text: `The controller of the information is the business operating ${BUSINESS}, exempt dealer (osek patur) no. 213396294. You can contact us by email at [yudiaka@yudiaka.com](mailto:yudiaka@yudiaka.com). This policy describes how personal information is used, in accordance with the Israeli Protection of Privacy Law, 5741–1981. Providing information is up to you. Without the details needed to process an order, ship it or respond to an inquiry, we may not be able to provide the requested service. Joining marketing emails is your choice.`,
    },
  ],
  sections: [
    {
      heading: '1. What information is collected',
      blocks: [
        {
          type: 'ol',
          items: [
            'Details you provide when ordering or contacting us: name, phone, shipping address and email address.',
            'Order details: the products ordered, and the wording or details for custom-made works.',
            'Details provided in a cancellation notice, including name and ID number as required by section 14I of the Consumer Protection Law, and order and contact details where provided.',
            'General technical information about use of the website (such as browser type and pages viewed), to operate and improve the website.',
          ],
        },
      ],
    },
    {
      heading: '2. What the information is used for',
      blocks: [
        {
          type: 'ol',
          items: [
            'Processing the order, preparing the work, shipping and customer service.',
            'Sending a receipt, contacting you about the order and handling cancellation notices and refunds.',
            'Sending updates and offers – only to those who have explicitly agreed. You can unsubscribe at any time.',
          ],
        },
      ],
    },
    {
      heading: '3. Sharing information with others',
      blocks: [
        {
          type: 'p',
          text: 'The Business does not sell or rent personal information. Information may be shared with the following parties, to the extent needed for these purposes:',
        },
        {
          type: 'ol',
          items: [
            'The courier company – to deliver the order.',
            'The payment processor – to process the payment and handle refunds.',
            'Providers that operate the website, manage orders and send messages, where used – to run the website, process orders, receive cancellation notices and provide service.',
            'Authorities or a competent body – where the law requires it.',
          ],
        },
      ],
    },
    {
      heading: '4. Payment and information security',
      blocks: [
        {
          type: 'ol',
          items: [
            'Credit card details are not stored by the Business; they are handled only by the payment processor, through secure processing.',
            'The Business uses accepted security measures to protect the information and prevent unlawful access to it.',
          ],
        },
      ],
    },
    {
      heading: '5. Cookies',
      blocks: [
        {
          type: 'p',
          text: 'The website may use cookies for proper operation – such as keeping your shopping cart – and for general statistics. You can block cookies in your browser settings, but some features of the website may then not work.',
        },
      ],
    },
    {
      heading: '6. Your rights',
      blocks: [
        {
          type: 'p',
          text: 'Under the law, you may review the information held about you, ask to correct or delete information that is not accurate, complete, clear or up to date, in accordance with the law, and ask to be removed from the mailing list. To do so, contact us using the details below.',
        },
      ],
    },
    {
      heading: '7. Changes to this policy',
      blocks: [
        {
          type: 'p',
          text: 'The Business may update this policy from time to time. The updated version will be published on this page with the date of the update.',
        },
      ],
    },
    {
      heading: '8. Privacy contact',
      blocks: [
        { type: 'p', text: CONTACT_HOURS },
        { type: 'p', text: CONTACT_LINE },
      ],
    },
  ],
};

export const SHIPPING_RETURNS_EN: LegalDoc = {
  slug: 'shipping-returns',
  title: 'Shipping and returns',
  description: `Delivery times, self-pickup, cancellations and returns at ${BUSINESS}.`,
  sections: [
    {
      heading: 'Shipping',
      blocks: [
        {
          type: 'ul',
          items: [
            '**Home delivery** – within up to 10 business days from the order (excluding Fridays, Shabbat and holidays).',
            '**Self-pickup** – by appointment, in Ramat Shlomo, Jerusalem.',
            '**Shipping abroad** – possible. Please say so when ordering; the shipping time and cost will be agreed with you before the order and payment are confirmed.',
            '**Shipping fees** – shown separately before the order is completed, according to the courier company\'s rates and the distance.',
            '**Custom-made works** – the preparation time is agreed with you in advance and is added to the shipping time.',
          ],
        },
      ],
    },
    {
      heading: 'Cancellations and returns',
      blocks: [
        {
          type: 'ul',
          items: [
            'When buying a product in a distance sale, you may cancel from the date of the transaction until 14 days after receiving the product or the document with the transaction details, whichever is later, subject to the exceptions in the law.',
            'A person with a disability, a senior citizen aged 65 or over and a new immigrant, as defined in the law, may cancel within four months of the latest of the transaction date, receipt of the product and receipt of the document with the transaction details, where the transaction included a conversation with the Business, including by electronic communication, subject to the exceptions in the law.',
            'For cancellation due to a change of mind, a fee of up to 5% of the transaction price, including shipping, or ₪100, whichever is lower, may be charged. If the product has already been received, the customer returns it to the place of business. The original packaging may be used if available. Opening the packaging or using the product does not in itself cancel the right to cancel, subject to the exceptions in the law.',
            'Where the cancellation is due to a defect, non-conformity with the order, non-delivery by the agreed date or another breach by the Business, no cancellation fee is charged. If the product has already been received, the customer makes it available to the Business at the place where it was delivered and lets us know.',
            'Within 14 days of receiving the cancellation notice, the amount paid is refunded, less any cancellation fee that may lawfully be charged. Any remaining charge is cancelled and a copy of the charge cancellation notice is given to the customer.',
          ],
        },
      ],
    },
    {
      heading: 'Custom-made works',
      blocks: [
        {
          type: 'p',
          text: 'Before production begins, a cancellation notice may be given in accordance with the right of cancellation and its conditions. Once production has begun, the exception to cancellation due to a change of mind applies to a product made specially for the customer as a result of the transaction, in accordance with the law. The customer\'s rights in the event of a defect, non-conformity or breach are preserved.',
        },
      ],
    },
    {
      heading: 'How to cancel',
      blocks: [
        { type: 'p', text: 'You can give a cancellation notice in any of the following ways.' },
        {
          type: 'ul',
          items: [
            'Using the [Cancel a purchase](/cancel) form on the website.',
            'By email to [yudiaka@yudiaka.com](mailto:yudiaka@yudiaka.com).',
            'By phone at [+972-52-766-5466](tel:+972527665466), or orally at the place of business.',
            `By registered mail to ${ADDRESS}.`,
          ],
        },
        {
          type: 'p',
          text: 'The cancellation notice must include your name and ID number. For an oral notice, please also give an additional identifying detail, if one was agreed when you ordered. You may add the order number to help us find it.',
        },
      ],
    },
  ],
};

export const ACCESSIBILITY_EN: LegalDoc = {
  slug: 'accessibility',
  title: 'Accessibility statement',
  description: `${BUSINESS} accessibility statement and how to contact us about accessibility.`,
  updated: '4.12.2026',
  intro: [
    {
      type: 'p',
      text: `${BUSINESS} considers it important to provide equal service to all customers, including people with disabilities.`,
    },
  ],
  sections: [
    {
      heading: '1. The website\'s status regarding the accessibility obligation',
      blocks: [
        {
          type: 'p',
          text: 'The Business is registered as an exempt dealer, and is therefore exempt from the obligation to make accessibility adjustments to its website under the Israeli Equal Rights for Persons with Disabilities (Service Accessibility Adjustments) Regulations, 5773–2013. Even so, we try to make the website easy for everyone to use.',
        },
      ],
    },
    {
      heading: '2. What we have tried to do on the website',
      blocks: [
        {
          type: 'ol',
          items: [
            'A layout suited to computers, tablets and mobile phones.',
            'Readable fonts at a comfortable size, in Hebrew (right to left) and in English (left to right).',
            'Text can be enlarged using the browser settings (Ctrl and +).',
          ],
        },
      ],
    },
    {
      heading: '3. Service by other means',
      blocks: [
        {
          type: 'p',
          text: 'You can also place an order, get product details and arrange a custom-made work by phone or email, without using the website. Self-pickup in Ramat Shlomo, Jerusalem, is by appointment – let us know if you need any adjustment.',
        },
      ],
    },
    {
      heading: '4. Accessibility inquiries',
      blocks: [
        { type: 'p', text: 'Having difficulty with the website? We will gladly help and fix what we can.' },
        { type: 'p', text: 'Name: Yehuda' },
        { type: 'p', text: CONTACT_LINE },
        { type: 'p', text: CONTACT_HOURS },
      ],
    },
  ],
};
