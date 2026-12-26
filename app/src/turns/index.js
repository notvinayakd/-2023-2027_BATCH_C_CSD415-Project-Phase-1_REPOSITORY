import { createElement } from 'react'
import { AcceptTerms, Present, Release, Ship } from './seller'
import { ClaimForm, Decide, Lock, Refund } from './buyer'
import { ConfirmDelivery, Examine, Stake } from './attestor'
import { Rule } from './arbitrator'
import { Answer, AskTurn, Collect, Escalate, Force, Lapse } from './shared'

// Which panel to show for each turn named in lib/turn.js.
const TURNS = {
  accept: AcceptTerms,
  ship: Ship,
  present: Present,
  fix: Present,
  ask: AskTurn,
  release: Release,
  lock: Lock,
  decide: Decide,
  claim: ClaimForm,
  refund: Refund,
  stake: Stake,
  examine: Examine,
  deliver: ConfirmDelivery,
  rule: Rule,
  answer: Answer,
  collect: Collect,
  escalate: Escalate,
  force: Force,
  lapse: Lapse,
}

export const TurnPanel = ({ name, ...props }) => createElement(TURNS[name], props)
