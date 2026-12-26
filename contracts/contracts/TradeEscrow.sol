// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.34;

interface ITradeRegistry {
    function useTrackingNumber(string calldata trackingNumber) external;
}

/// @title TrustLC trade escrow
/// @notice One contract holds one deal, modelled on a Letter of Credit.
///         The seller is paid when the documents pass and delivery is
///         confirmed, or at once when the buyer accepts with the secret card.
///
/// The normal path:
///   Proposed -> Accepted -> Locked -> Shipped -> Paid
///
/// While Shipped, two things happen in order: the attestors pass the documents
/// (2 of 3), then they confirm delivery (2 of 3). After that the buyer has
/// 72 hours to make a claim. If nothing is claimed, the seller can be paid.
///
/// Money is always moved last in a function, after every state change.
contract TradeEscrow {
    // =============================================================
    //                            TYPES
    // =============================================================

    enum Phase {
        Proposed, // 0: terms written, waiting for the seller
        Accepted, // 1: waiting for three stakes, then the buyer's money
        Locked, // 2: money is in, waiting for shipment
        Shipped, // 3: documents, then delivery
        Arbitration, // 4: frozen until the arbitrator rules
        Paid, // 5: finished, seller paid
        Refunded, // 6: finished, buyer refunded
        Lapsed // 7: finished, no money was ever locked
    }

    enum Docs {
        None, // 0: not presented yet
        Checking, // 1: attestors are voting
        Passed, // 2: 2 of 3 said they match
        Refused // 3: 2 of 3 said they do not match
    }

    // Why an escrow went to the arbitrator.
    enum Why {
        Nothing, // 0
        Fraud, // 1: buyer's claim
        NeverArrived, // 2: buyer's claim
        FaultyDocuments, // 3: buyer's claim
        SellerAsked, // 4: documents refused, seller disagrees
        NoDocumentVote, // 5: attestors did not vote in time
        NoDelivery // 6: delivery was not confirmed in time
    }

    // How it finished.
    enum How {
        Open, // 0
        CardAccepted, // 1: buyer sent the secret from the card
        NoObjection, // 2: 72 hours passed without a claim
        Ruling, // 3: arbitrator decided
        ArbitratorSilent, // 4: arbitrator missed the deadline
        NotShipped, // 5: buyer took the money back
        NoDocuments, // 6: seller did not present good documents in time
        SetupExpired // 7: money was never locked
    }

    struct Terms {
        string ref; // the buyer's order number
        string goods;
        string origin;
        string destination;
        uint32 packages;
        uint64 weightGrams;
        uint8 requiredDocs; // bit 0 invoice, bit 1 packing list, bit 2 transport document
        uint256 amount;
        uint64 setupDeadline; // accept, stake and lock by
        uint64 shipBy;
        uint64 expiry; // last day to present documents
        uint32 arbitrationWindow; // seconds
    }

    // Everything a screen needs, in one read.
    struct Info {
        Terms terms;
        address buyer;
        address seller;
        address arbitrator;
        address[3] attestors;
        uint256 createdBlock;
        Phase phase;
        Docs docs;
        Why why;
        How how;
        string trackingNumber;
        bytes32 secretHash;
        bytes32[3] docHashes;
        uint32 round;
        uint8[3] docVotes; // 0 no vote, 1 match, 2 do not match
        bytes32[3] deliveryVotes; // the courier record each attestor saw
        uint256[3] stakes;
        bool[3] slashed;
        uint256[3] rewards;
        uint64 lockedAt;
        uint64 shippedAt;
        uint64 presentBy;
        uint64 askBy; // after a refusal: last moment to ask the arbitrator
        uint64 examineBy;
        uint64 deliverBy;
        uint64 deliveredAt;
        bytes32 recordHash; // the record two attestors agreed on
        uint64 objectBy;
        uint64 ruleBy;
        uint64 closedAt;
        uint256 bond;
    }

    // =============================================================
    //                          CONSTANTS
    // =============================================================

    uint256 public constant FEE_BPS = 200; // 2%, shared by the attestors
    uint256 public constant ARBITRATOR_FEE_BPS = 200; // 2%, only if there is a ruling
    uint256 public constant BOND_BPS = 500; // 5%, posted with a claim
    uint256 public constant SLASH_BPS = 2000; // 20%, for not voting on documents
    uint8 public constant MAX_ANSWERS = 5; // for each side

    uint64 public constant PRESENT_WINDOW = 21 days;
    uint64 public constant EXAMINE_WINDOW = 5 days;
    uint64 public constant ASK_WINDOW = 3 days;
    uint64 public constant DELIVERY_WINDOW = 30 days;
    uint64 public constant OBJECT_WINDOW = 72 hours;

    // Enough for any normal wallet to receive money. A cap, so that a hostile
    // one cannot burn the caller's gas and block the payment of everyone else.
    uint256 private constant PAY_GAS = 50_000;

    // =============================================================
    //                           STORAGE
    // =============================================================

    // Shared by every escrow of one registry. Two attestors together always
    // stake as much as they could steal, so the amount is at most two stakes.
    ITradeRegistry public immutable registry;
    uint256 public immutable STAKE;
    uint256 public immutable MAX_AMOUNT;

    Info private info;

    // Slashed stake. Shared out together with the fee in _settleAttestors.
    uint256 private pot;

    // The blocks in which something happened, so a screen can fetch the history
    // straight from them. Public networks refuse to search a long range.
    uint64[] private blocks;

    mapping(address => uint8) private answers;

    // Money that could not be pushed, and attestors' stakes and rewards.
    mapping(address => uint256) public owed;

    // =============================================================
    //                            EVENTS
    // =============================================================

    event Accepted();
    event Staked(address indexed attestor);
    event Locked(uint256 total);
    event Shipped(string trackingNumber);
    event Presented(uint32 round, bytes32[3] hashes);
    event DocumentVote(address indexed attestor, uint32 round, bool matches, string reason);
    event DocumentsPassed(uint32 round);
    event DocumentsRefused(uint32 round);
    event DeliveryVote(address indexed attestor, bytes32 recordHash);
    event DeliveryConfirmed(uint64 objectBy);
    event SentToArbitrator(Why why, string statement, bytes32 evidenceHash);
    event Answered(address indexed by, string statement, bytes32 evidenceHash);
    event Ruled(bool sellerPaid, bool[3] falseVotes);
    event Slashed(address indexed attestor, uint256 amount);
    event Finished(Phase phase, How how, address to, uint256 amount);
    event Collected(address indexed who, uint256 amount);

    modifier logged() {
        _;
        uint256 n = blocks.length;
        if (n == 0 || blocks[n - 1] != block.number) blocks.push(uint64(block.number));
    }

    // =============================================================
    //                           PROPOSE
    // =============================================================

    /// @dev Deployed once by TradeRegistry. Each deal is a small clone of it.
    constructor(uint256 stake_) {
        require(stake_ >= 10000, "Stake too small"); // keeps percentages exact enough
        registry = ITradeRegistry(msg.sender);
        STAKE = stake_;
        MAX_AMOUNT = 2 * stake_;
    }

    /// @dev Called by TradeRegistry in the same transaction that makes the clone.
    function start(
        address buyer,
        address seller,
        address arbitrator,
        address[3] calldata attestors,
        Terms calldata terms
    ) external {
        require(msg.sender == address(registry) && info.buyer == address(0), "Already started");
        address[6] memory people = [
            buyer,
            seller,
            arbitrator,
            attestors[0],
            attestors[1],
            attestors[2]
        ];
        for (uint256 i = 0; i < 6; i++) {
            require(people[i] != address(0), "Missing wallet");
            for (uint256 j = 0; j < i; j++) {
                require(people[i] != people[j], "Wallets must be different");
            }
        }
        require(terms.amount > 0 && terms.amount <= MAX_AMOUNT, "Amount out of range");
        require(bytes(terms.ref).length > 0 && bytes(terms.goods).length > 0, "Missing terms");
        require(terms.packages > 0 && terms.weightGrams > 0, "Missing quantity");
        require(terms.requiredDocs > 0 && terms.requiredDocs < 8, "Choose a document");
        require(terms.setupDeadline > block.timestamp, "Setup date has passed");
        require(terms.shipBy > terms.setupDeadline, "Ship date too early");
        require(terms.expiry > terms.shipBy, "Expiry too early");
        require(terms.arbitrationWindow >= 1 days, "Arbitration too short");

        info.terms = terms;
        info.buyer = buyer;
        info.seller = seller;
        info.arbitrator = arbitrator;
        info.attestors = attestors;
        info.createdBlock = block.number;
    }

    // =============================================================
    //                    ACCEPT, STAKE, LOCK
    // =============================================================

    function accept() external logged {
        _only(info.seller);
        _inPhase(Phase.Proposed);
        _before(info.terms.setupDeadline);
        info.phase = Phase.Accepted;
        emit Accepted();
    }

    function stake() external payable logged {
        uint256 i = _attestor();
        _inPhase(Phase.Accepted);
        _before(info.terms.setupDeadline);
        require(info.stakes[i] == 0, "Already staked");
        require(msg.value == STAKE, "Send exactly the stake");
        info.stakes[i] = STAKE;
        emit Staked(msg.sender);
    }

    function lock() external payable logged {
        _only(info.buyer);
        _inPhase(Phase.Accepted);
        _before(info.terms.setupDeadline);
        for (uint256 i = 0; i < 3; i++) {
            require(info.stakes[i] == STAKE, "All attestors must stake first");
        }
        require(msg.value == info.terms.amount + _fee(), "Send the amount plus 2%");
        info.phase = Phase.Locked;
        info.lockedAt = uint64(block.timestamp);
        emit Locked(msg.value);
    }

    /// @notice Closes a deal whose money was never locked, so stakes come free.
    function lapse() external logged {
        require(
            info.phase == Phase.Proposed || info.phase == Phase.Accepted,
            "Not in setup"
        );
        _after(info.terms.setupDeadline);
        _settleAttestors(false, false);
        _close(Phase.Lapsed, How.SetupExpired, address(0), 0);
    }

    // =============================================================
    //                            SHIP
    // =============================================================

    /// @param secretHash Fingerprint of the secret on the printed card. The
    ///        secret itself never leaves the seller's browser. See `cardHash`.
    function ship(string calldata trackingNumber, bytes32 secretHash) external logged {
        _only(info.seller);
        _inPhase(Phase.Locked);
        _before(info.terms.shipBy);
        require(secretHash != bytes32(0), "Missing card");
        info.phase = Phase.Shipped;
        info.shippedAt = uint64(block.timestamp);
        info.trackingNumber = trackingNumber;
        info.secretHash = secretHash;
        uint64 presentBy = uint64(block.timestamp) + PRESENT_WINDOW;
        info.presentBy = presentBy < info.terms.expiry ? presentBy : info.terms.expiry;
        // Reverts if any other escrow has used this number.
        registry.useTrackingNumber(trackingNumber);
        emit Shipped(trackingNumber);
    }

    /// @notice The buyer takes the money back when the seller did not ship, or
    ///         did not present documents that passed, in time.
    function refund() external logged {
        _only(info.buyer);
        How how;
        if (info.phase == Phase.Locked) {
            _after(info.terms.shipBy);
            how = How.NotShipped;
        } else {
            _inPhase(Phase.Shipped);
            require(
                info.docs == Docs.None || info.docs == Docs.Refused,
                "Documents were presented"
            );
            _after(info.presentBy);
            // A refusal on the last day must still leave time to dispute it.
            if (info.docs == Docs.Refused) _after(info.askBy);
            how = How.NoDocuments;
        }
        uint256 back = _settleAttestors(false, true);
        _close(Phase.Refunded, how, info.buyer, info.terms.amount + back);
    }

    // =============================================================
    //                          DOCUMENTS
    // =============================================================

    /// @notice Files stay off the blockchain. Only fingerprints are stored.
    function present(bytes32[3] calldata hashes) external logged {
        _only(info.seller);
        _inPhase(Phase.Shipped);
        require(
            info.docs == Docs.None || info.docs == Docs.Refused,
            "Already presented"
        );
        _before(info.presentBy);
        for (uint256 i = 0; i < 3; i++) {
            bool needed = (info.terms.requiredDocs >> i) & 1 == 1;
            require(!needed || hashes[i] != bytes32(0), "Missing document");
        }
        info.docs = Docs.Checking;
        info.docHashes = hashes;
        info.round += 1;
        delete info.docVotes;
        info.examineBy = uint64(block.timestamp) + EXAMINE_WINDOW;
        emit Presented(info.round, hashes);
    }

    /// @param round The presentation being judged, so a vote can never land on
    ///        files that were replaced after the attestor read them.
    function voteDocuments(uint32 round, bool matches, string calldata reason) external logged {
        uint256 i = _attestor();
        _inPhase(Phase.Shipped);
        require(info.docs == Docs.Checking && round == info.round, "Not being checked");
        _before(info.examineBy);
        require(info.docVotes[i] == 0, "Already voted");
        require(matches || bytes(reason).length > 0, "Say what differs");
        uint8 vote = matches ? 1 : 2;
        info.docVotes[i] = vote;
        emit DocumentVote(msg.sender, round, matches, reason);

        uint256 count;
        for (uint256 j = 0; j < 3; j++) {
            if (info.docVotes[j] == vote) count++;
        }
        if (count < 2) return;
        if (matches) {
            info.docs = Docs.Passed;
            info.deliverBy = uint64(block.timestamp) + DELIVERY_WINDOW;
            emit DocumentsPassed(round);
        } else {
            info.docs = Docs.Refused;
            uint64 askBy = uint64(block.timestamp) + ASK_WINDOW;
            info.askBy = askBy > info.presentBy ? askBy : info.presentBy;
            emit DocumentsRefused(round);
        }
    }

    // =============================================================
    //                           DELIVERY
    // =============================================================

    /// @param recordHash Fingerprint of the courier's public record. Two
    ///        attestors must have seen the very same record.
    function voteDelivered(bytes32 recordHash) external logged {
        uint256 i = _attestor();
        _inPhase(Phase.Shipped);
        require(info.docs == Docs.Passed, "Documents have not passed");
        require(info.deliveredAt == 0, "Already confirmed");
        _before(info.deliverBy);
        require(info.deliveryVotes[i] == bytes32(0), "Already voted");
        require(recordHash != bytes32(0), "Missing record");
        info.deliveryVotes[i] = recordHash;
        emit DeliveryVote(msg.sender, recordHash);

        for (uint256 j = 0; j < 3; j++) {
            if (j != i && info.deliveryVotes[j] == recordHash) {
                info.deliveredAt = uint64(block.timestamp);
                info.recordHash = recordHash;
                info.objectBy = uint64(block.timestamp) + OBJECT_WINDOW;
                emit DeliveryConfirmed(info.objectBy);
                return;
            }
        }
    }

    // =============================================================
    //                        PAYING THE SELLER
    // =============================================================

    /// @notice The buyer sends the secret from the card. Pays at once, even if
    ///         the attestors have not finished, and waives any document fault.
    ///         A copied card is useless to anyone but the buyer.
    function acceptGoods(string calldata secret) external logged {
        _only(info.buyer);
        require(
            info.phase == Phase.Shipped || info.phase == Phase.Arbitration,
            "Nothing to accept"
        );
        require(cardHash(secret) == info.secretHash, "Code does not match");
        uint256 back = _settleAttestors(true, true) + info.bond;
        address buyer = info.buyer;
        _close(Phase.Paid, How.CardAccepted, info.seller, info.terms.amount);
        _pay(buyer, back);
    }

    /// @notice After 72 hours without a claim. Anyone may call it.
    function release() external logged {
        _inPhase(Phase.Shipped);
        require(info.deliveredAt != 0, "Delivery not confirmed");
        _after(info.objectBy);
        uint256 back = _settleAttestors(true, true);
        address buyer = info.buyer;
        _close(Phase.Paid, How.NoObjection, info.seller, info.terms.amount);
        _pay(buyer, back);
    }

    /// @notice How the card's secret becomes the fingerprint stored by `ship`.
    ///         The chain and this address are mixed in, so a card works here only.
    function cardHash(string memory secret) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), secret));
    }

    // =============================================================
    //                     CLAIMS AND ARBITRATION
    // =============================================================

    /// @notice The buyer freezes the money by posting a 5% bond.
    function claim(Why why, string calldata statement, bytes32 evidenceHash) external payable logged {
        _only(info.buyer);
        _inPhase(Phase.Shipped);
        require(info.deliveredAt != 0, "Delivery not confirmed");
        _before(info.objectBy);
        require(why >= Why.Fraud && why <= Why.FaultyDocuments, "Not a reason");
        require(bytes(statement).length > 0, "Say what happened");
        require(msg.value == bondAmount(), "Send the 5% bond");
        info.bond = msg.value;
        _arbitrate(why, statement, evidenceHash);
    }

    /// @notice The seller disagrees with a refusal of the documents.
    function askArbitrator(string calldata statement, bytes32 evidenceHash) external logged {
        _only(info.seller);
        _inPhase(Phase.Shipped);
        require(info.docs == Docs.Refused, "Documents were not refused");
        _before(info.askBy);
        require(bytes(statement).length > 0, "Say why");
        _arbitrate(Why.SellerAsked, statement, evidenceHash);
    }

    /// @notice When the attestors run out of time. Anyone may call it.
    ///         Missing the document vote costs 20% of the stake. A missing
    ///         delivery vote costs nothing, because an honest attestor cannot
    ///         confirm a delivery that has not happened.
    function escalate() external logged {
        _inPhase(Phase.Shipped);
        if (info.docs == Docs.Checking) {
            _after(info.examineBy);
            for (uint256 i = 0; i < 3; i++) {
                if (info.docVotes[i] == 0) _slash(i, (STAKE * SLASH_BPS) / 10000);
            }
            _arbitrate(Why.NoDocumentVote, "", bytes32(0));
        } else {
            require(
                info.docs == Docs.Passed && info.deliveredAt == 0,
                "Nothing to escalate"
            );
            _after(info.deliverBy);
            _arbitrate(Why.NoDelivery, "", bytes32(0));
        }
    }

    /// @notice Buyer or seller adds their side while the arbitrator decides.
    function answer(string calldata statement, bytes32 evidenceHash) external logged {
        require(msg.sender == info.buyer || msg.sender == info.seller, "Not your part");
        _inPhase(Phase.Arbitration);
        require(bytes(statement).length > 0, "Say something");
        require(++answers[msg.sender] <= MAX_ANSWERS, "You have said enough");
        emit Answered(msg.sender, statement, evidenceHash);
    }

    /// @param falseVotes Attestors whose vote was a lie. Each loses the stake.
    function rule(bool paySeller, bool[3] calldata falseVotes) external logged {
        _only(info.arbitrator);
        _inPhase(Phase.Arbitration);
        _before(info.ruleBy);
        for (uint256 i = 0; i < 3; i++) {
            if (!falseVotes[i]) continue;
            require(
                info.docVotes[i] != 0 || info.deliveryVotes[i] != bytes32(0),
                "That attestor did not vote"
            );
            _slash(i, info.stakes[i]);
        }
        emit Ruled(paySeller, falseVotes);

        uint256 fee = (info.terms.amount * ARBITRATOR_FEE_BPS) / 10000;
        uint256 back = _settleAttestors(paySeller, true);
        address buyer = info.buyer;
        address arbitrator = info.arbitrator;
        // The bond follows the ruling: to the seller, or back to the buyer.
        uint256 main = info.terms.amount - fee + info.bond;
        if (paySeller) {
            _close(Phase.Paid, How.Ruling, info.seller, main);
            _pay(buyer, back);
        } else {
            _close(Phase.Refunded, How.Ruling, buyer, main + back);
        }
        _pay(arbitrator, fee);
    }

    /// @notice If the arbitrator never rules: the seller is paid when delivery
    ///         was confirmed, otherwise the buyer is refunded. No arbitrator
    ///         fee, and the bond goes back to the buyer.
    function forceRuling() external logged {
        _inPhase(Phase.Arbitration);
        _after(info.ruleBy);
        bool paySeller = info.deliveredAt != 0;
        uint256 back = _settleAttestors(paySeller, true) + info.bond;
        address buyer = info.buyer;
        if (paySeller) {
            _close(Phase.Paid, How.ArbitratorSilent, info.seller, info.terms.amount);
            _pay(buyer, back);
        } else {
            _close(Phase.Refunded, How.ArbitratorSilent, buyer, info.terms.amount + back);
        }
    }

    // =============================================================
    //                           COLLECT
    // =============================================================

    /// @notice Attestors take back their stake and reward here. Anyone whose
    ///         wallet refused a payment can also collect it here.
    function collect() external logged {
        uint256 value = owed[msg.sender];
        require(value > 0, "Nothing to collect");
        owed[msg.sender] = 0;
        (bool ok, ) = payable(msg.sender).call{value: value}("");
        require(ok, "Transfer failed");
        emit Collected(msg.sender, value);
    }

    // =============================================================
    //                            VIEWS
    // =============================================================

    function getInfo() external view returns (Info memory) {
        return info;
    }

    /// @notice The blocks to read events from, oldest first.
    function history() external view returns (uint64[] memory) {
        return blocks;
    }

    function bondAmount() public view returns (uint256) {
        return (info.terms.amount * BOND_BPS) / 10000;
    }

    // =============================================================
    //                          INTERNALS
    // =============================================================

    function _fee() private view returns (uint256) {
        return (info.terms.amount * FEE_BPS) / 10000;
    }

    function _only(address who) private view {
        require(msg.sender == who, "Not your part");
    }

    function _inPhase(Phase phase) private view {
        require(info.phase == phase, "Not possible at this step");
    }

    function _before(uint64 deadline) private view {
        require(block.timestamp <= deadline, "Too late");
    }

    function _after(uint64 deadline) private view {
        require(block.timestamp > deadline, "Too early");
    }

    function _attestor() private view returns (uint256) {
        for (uint256 i = 0; i < 3; i++) {
            if (info.attestors[i] == msg.sender) return i;
        }
        revert("Not your part");
    }

    function _arbitrate(Why why, string memory statement, bytes32 evidenceHash) private {
        info.phase = Phase.Arbitration;
        info.why = why;
        info.ruleBy = uint64(block.timestamp) + info.terms.arbitrationWindow;
        emit SentToArbitrator(why, statement, evidenceHash);
    }

    function _slash(uint256 i, uint256 value) private {
        info.stakes[i] -= value;
        info.slashed[i] = true;
        pot += value;
        emit Slashed(info.attestors[i], value);
    }

    /// Frees the stakes and shares the pot (the 2% fee plus slashed stake)
    /// between the votes that agree with the result. When the seller is paid,
    /// those are "documents match" and "delivered". When the buyer is refunded,
    /// they are "documents do not match". Anyone ruled a liar gets nothing.
    /// A delivery vote earns only if a second attestor saw the same record, so
    /// guessing a record pays nothing.
    /// Returns what nobody earned, which goes to the buyer, who paid the fee.
    function _settleAttestors(bool sellerPaid, bool feeWasLocked) private returns (uint256) {
        uint256 total = pot + (feeWasLocked ? _fee() : 0);
        pot = 0;
        uint256[3] memory right;
        uint256 count;
        for (uint256 i = 0; i < 3; i++) {
            if (info.stakes[i] == 0) continue; // never staked, or ruled false
            if (info.docVotes[i] == (sellerPaid ? 1 : 2)) right[i]++;
            if (sellerPaid && info.deliveredAt != 0 && info.deliveryVotes[i] == info.recordHash) {
                right[i]++;
            }
            count += right[i];
        }
        uint256 left = total;
        for (uint256 i = 0; i < 3; i++) {
            uint256 reward = count == 0 ? 0 : (total * right[i]) / count;
            left -= reward;
            info.rewards[i] = reward;
            owed[info.attestors[i]] += info.stakes[i] + reward;
        }
        return left;
    }

    function _close(Phase phase, How how, address to, uint256 value) private {
        info.phase = phase;
        info.how = how;
        info.closedAt = uint64(block.timestamp);
        emit Finished(phase, how, to, value);
        _pay(to, value);
    }

    /// A wallet that refuses money must not freeze the deal, so a failed
    /// payment is kept for `collect` instead of reverting.
    function _pay(address to, uint256 value) private {
        if (value == 0) return;
        (bool ok, ) = payable(to).call{value: value, gas: PAY_GAS}("");
        if (!ok) owed[to] += value;
    }
}
